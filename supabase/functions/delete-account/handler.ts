/**
 * Deletes the signed-in user's Friendship Reminder account, for the app's Delete Account button.
 *
 * 1. Checks who is asking, from their access token (the account server answers for it).
 * 2. On iPhone the app also sends a one-time code from Apple's sign-in sheet, just shown again. It is
 *    traded with Apple for the user's Apple tokens. A code from another Apple ID than the account's
 *    stops here, with nothing deleted.
 * 3. Deletes the user. The database deletes their rows (people, blocked dates, settings) with them.
 *    A user deleted already counts as deleted.
 * 4. Tells Apple to revoke the tokens: the app then leaves the user's list of apps using their Apple
 *    ID, as Apple asks of apps that delete accounts. Anything going wrong with Apple doesn't stop the
 *    deletion: it is logged, and the user can still remove the app in their Apple ID settings.
 *
 * Everything outside the function (the environment, the network, the clock, signing) comes in as
 * arguments, so `handler_test.ts` runs it all without either.
 */

/** Apple's key for Sign in with Apple, to make the client secret Apple's token calls need. */
export interface AppleKey {
  teamId: string;
  keyId: string;
  /** The `.p8` file's text (PKCS #8, PEM). */
  privateKey: string;
  /** The iPhone app's ID: Apple made the code for it. */
  clientId: string;
}

export interface Env {
  supabaseUrl: string;
  /** The project's secret key: only it may delete users. Never leaves the function. */
  secretKey: string;
  /** The publishable key, for asking who the token belongs to (when the request has none). */
  publishableKey: string;
  /** `null` until the Apple secrets are set: accounts are then deleted without telling Apple. */
  apple: AppleKey | null;
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The iPhone app's ID, unless `APPLE_CLIENT_ID` says otherwise. */
const IPHONE_APP = "io.github.charliespy.friends";
const APPLE = "https://appleid.apple.com";

/** Reads the settings Supabase and `supabase secrets set` put in the function's environment. */
export function envFrom(get: (name: string) => string | undefined): Env {
  // Projects on the new API keys get them as JSON (`{"default": "sb_secret_…"}`); older ones as the
  // service role key.
  let secretKey = get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!secretKey) secretKey = firstKey(get("SUPABASE_SECRET_KEYS"));
  let publishableKey = get("SUPABASE_ANON_KEY") ?? "";
  if (!publishableKey) publishableKey = firstKey(get("SUPABASE_PUBLISHABLE_KEYS"));
  const teamId = get("APPLE_TEAM_ID");
  const keyId = get("APPLE_KEY_ID");
  const privateKey = get("APPLE_PRIVATE_KEY");
  return {
    supabaseUrl: (get("SUPABASE_URL") ?? "").replace(/\/+$/, ""),
    secretKey,
    publishableKey,
    apple:
      teamId && keyId && privateKey
        ? {
            teamId,
            keyId,
            privateKey,
            clientId: get("APPLE_CLIENT_ID") || IPHONE_APP,
          }
        : null,
  };
}

function firstKey(json: string | undefined): string {
  try {
    const keys = JSON.parse(json ?? "") as Record<string, unknown>;
    const key = keys.default ?? Object.values(keys)[0];
    return typeof key === "string" ? key : "";
  } catch {
    return "";
  }
}

/** An answer in the shape the app reads (`error_code` and `msg`, as Supabase Auth's own). */
function answer(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Identity {
  provider?: string;
  id?: string;
  identity_data?: { sub?: string };
}

interface User {
  id?: string;
  identities?: Identity[];
}

export async function handle(
  req: Request,
  env: Env,
  fetch: Fetch,
  now: () => number = Date.now,
  sign: (key: AppleKey, nowSeconds: number) => Promise<string> = clientSecret,
): Promise<Response> {
  if (req.method !== "POST") return answer(405, { error_code: "method_not_allowed", msg: "Use POST." });
  if (!env.supabaseUrl || !env.secretKey) {
    console.error("delete-account: SUPABASE_URL or the secret key is missing");
    return answer(500, {
      error_code: "not_set_up",
      msg: "The function isn't set up.",
    });
  }
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer \S+$/.test(auth)) {
    return answer(401, {
      error_code: "session_not_found",
      msg: "Sign in first.",
    });
  }

  // 1. Who is asking.
  const me = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: auth,
      apikey: req.headers.get("apikey") || env.publishableKey,
    },
  });
  const user = (await readJson(me)) as User | null;
  if (me.status === 401 || me.status === 403 || me.status === 404) {
    // Deleted already (a second tap, or another device first): done.
    if ((user as { error_code?: unknown } | null)?.error_code === "user_not_found") {
      return answer(200, { deleted: true });
    }
    return answer(401, {
      error_code: "session_not_found",
      msg: "The sign-in has ended.",
    });
  }
  if (!me.ok || typeof user?.id !== "string" || !user.id) {
    return answer(502, {
      error_code: "auth_unavailable",
      msg: `Auth answered ${me.status} without a user.`,
    });
  }

  // 2. Apple: the code is traded (and checked to be the account's Apple ID) before anything is
  // deleted, but Apple is only told once the account is gone.
  const body = (await readJson(req)) as { appleCode?: unknown } | null;
  const code = typeof body?.appleCode === "string" && body.appleCode ? body.appleCode : null;
  const sub = appleSub(user);
  let apple: AppleTokens | null = null;
  if (code && !env.apple) {
    console.warn("delete-account: the Apple secrets aren't set, so Apple wasn't told");
  } else if (code && !sub) {
    console.warn("delete-account: the account has no Apple ID, so Apple wasn't told");
  } else if (code && env.apple && sub) {
    const traded = await appleTokens(code, sub, env.apple, fetch, now, sign);
    if (traded === "other_apple_id") {
      return answer(409, {
        error_code: "other_apple_id",
        msg: "Apple signed in with another Apple ID than the account's.",
      });
    }
    apple = traded;
  }

  // 3. The account.
  const headers: Record<string, string> = { apikey: env.secretKey };
  // A service role key is a token itself; the new secret keys go in `apikey` alone.
  if (env.secretKey.startsWith("eyJ")) headers.Authorization = `Bearer ${env.secretKey}`;
  const gone = await fetch(`${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
    method: "DELETE",
    headers,
  });
  // 404: deleted already, meanwhile.
  if (!gone.ok && gone.status !== 404) {
    console.error(`delete-account: deleting the user failed: ${gone.status} ${await gone.text()}`);
    return answer(502, { error_code: "delete_failed", msg: "Couldn't delete the account." });
  }

  // 4. Apple, now that the account is gone.
  if (apple) await revoke(apple, fetch);
  return answer(200, { deleted: true });
}

/** A body as JSON, or `null` when there is none or it isn't JSON. */
async function readJson(from: Request | Response): Promise<unknown> {
  try {
    return await from.json();
  } catch {
    return null;
  }
}

/** The account's Apple ID (Apple's `sub`), when it signed in with Apple. */
function appleSub(user: User): string | null {
  const apple = user.identities?.find((i) => i.provider === "apple");
  return apple?.identity_data?.sub ?? apple?.id ?? null;
}

/** What it takes to revoke the user's Apple tokens later. */
interface AppleTokens {
  key: AppleKey;
  secret: string;
  token: string;
  hint: "refresh_token" | "access_token";
}

/**
 * Trades `code` for the user's Apple tokens. `"other_apple_id"` when they are another Apple ID's
 * than `sub`; `null` when the trade didn't work (logged).
 */
async function appleTokens(
  code: string,
  sub: string,
  key: AppleKey,
  fetch: Fetch,
  now: () => number,
  sign: (key: AppleKey, nowSeconds: number) => Promise<string>,
): Promise<AppleTokens | "other_apple_id" | null> {
  try {
    const secret = await sign(key, Math.floor(now() / 1000));
    const traded = await fetch(
      `${APPLE}/auth/token`,
      appleForm(key, secret, { code, grant_type: "authorization_code" }),
    );
    if (!traded.ok) {
      console.error(`delete-account: Apple wouldn't take the code: ${traded.status} ${await traded.text()}`);
      return null;
    }
    const tokens = (await readJson(traded)) as {
      id_token?: string;
      refresh_token?: string;
      access_token?: string;
    } | null;
    const whose = tokens?.id_token ? jwtClaims(tokens.id_token).sub : undefined;
    if (whose && whose !== sub) return "other_apple_id";
    if (tokens?.refresh_token) return { key, secret, token: tokens.refresh_token, hint: "refresh_token" };
    if (tokens?.access_token) return { key, secret, token: tokens.access_token, hint: "access_token" };
    console.error("delete-account: Apple answered without tokens");
    return null;
  } catch (e) {
    console.error(`delete-account: trading Apple's code failed: ${e}`);
    return null;
  }
}

/** Tells Apple to revoke the tokens. How it went only reaches the log. */
async function revoke(apple: AppleTokens, fetch: Fetch): Promise<void> {
  try {
    const revoked = await fetch(
      `${APPLE}/auth/revoke`,
      appleForm(apple.key, apple.secret, { token: apple.token, token_type_hint: apple.hint }),
    );
    if (!revoked.ok) {
      console.error(`delete-account: Apple wouldn't revoke: ${revoked.status} ${await revoked.text()}`);
    }
  } catch (e) {
    console.error(`delete-account: telling Apple failed: ${e}`);
  }
}

function appleForm(key: AppleKey, secret: string, fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: key.clientId, client_secret: secret, ...fields }).toString(),
  };
}

/** A JWT's claims, unchecked: this one came straight from Apple over HTTPS. */
function jwtClaims(jwt: string): { sub?: string } {
  try {
    const part = jwt.split(".")[1] ?? "";
    const json = atob(
      part
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(part.length / 4) * 4, "="),
    );
    return JSON.parse(json) as { sub?: string };
  } catch {
    return {};
  }
}

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The client secret Apple's token calls need: a JWT signed with the app's key (ES256), good for five minutes. */
export async function clientSecret(key: AppleKey, nowSeconds: number): Promise<string> {
  const pem = key.privateKey.replace(/\\n/g, "\n");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const signer = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const encode = (v: unknown) => base64url(new TextEncoder().encode(JSON.stringify(v)));
  const unsigned = `${encode({ alg: "ES256", kid: key.keyId })}.${encode({
    iss: key.teamId,
    iat: nowSeconds,
    exp: nowSeconds + 300,
    aud: APPLE,
    sub: key.clientId,
  })}`;
  // WebCrypto's ECDSA signature is r and s side by side, which is what a JWT carries.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signer,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}
