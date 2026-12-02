// Run with `npm run check:functions` (Deno). No network: Supabase and Apple are stood in for.
import assert from "node:assert/strict";
import { clientSecret, envFrom, handle, type AppleKey, type Env } from "./handler.ts";

const APPLE_KEY: AppleKey = {
  teamId: "TEAM123456",
  keyId: "KEY1234567",
  privateKey: "unused",
  clientId: "app.test",
};
const ENV: Env = {
  supabaseUrl: "https://project.supabase.co",
  secretKey: "sb_secret_test",
  publishableKey: "sb_publishable_test",
  apple: APPLE_KEY,
};

function idToken(sub: string): string {
  const part = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "");
  return `${part({ alg: "RS256" })}.${part({ sub })}.sig`;
}

/** Answers each request by its method and URL, and remembers them. */
function server(answers: Record<string, () => Response>) {
  const sent: { key: string; init?: RequestInit }[] = [];
  const fetch = (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    sent.push({ key, init });
    const make = answers[key];
    if (!make) throw new Error(`unexpected ${key}`);
    return Promise.resolve(make());
  };
  return { fetch, sent, keys: () => sent.map((s) => s.key) };
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const USER = json(200, {
  id: "user-1",
  identities: [
    {
      provider: "apple",
      id: "apple-sub-1",
      identity_data: { sub: "apple-sub-1" },
    },
  ],
});
const WHO = "GET https://project.supabase.co/auth/v1/user";
const DELETE = "DELETE https://project.supabase.co/auth/v1/admin/users/user-1";
const TOKEN = "POST https://appleid.apple.com/auth/token";
const REVOKE = "POST https://appleid.apple.com/auth/revoke";

function request(body: unknown, auth = "Bearer access-1") {
  return new Request("https://project.supabase.co/functions/v1/delete-account", {
    method: "POST",
    headers: { Authorization: auth, apikey: "sb_publishable_test" },
    body: JSON.stringify(body),
  });
}

const sign = () => Promise.resolve("client-secret");
const run = (req: Request, s: ReturnType<typeof server>, env = ENV) => handle(req, env, s.fetch, () => 0, sign);

Deno.test("deletes the user who asks, without Apple from the Mac", async () => {
  const s = server({ [WHO]: USER, [DELETE]: json(200, {}) });
  const res = await run(request({ appleCode: null }), s);
  assert.equal(res.status, 200);
  assert.deepEqual(s.keys(), [WHO, DELETE]);
  assert.equal((s.sent[0]!.init!.headers as Record<string, string>).Authorization, "Bearer access-1");
  // The new secret keys go in `apikey` alone.
  assert.deepEqual(s.sent[1]!.init!.headers, { apikey: "sb_secret_test" });
});

Deno.test("with Apple's code, checks it before deleting and revokes the Apple tokens after", async () => {
  const s = server({
    [WHO]: USER,
    [TOKEN]: json(200, {
      id_token: idToken("apple-sub-1"),
      refresh_token: "apple-refresh",
      access_token: "a",
    }),
    [REVOKE]: json(200, {}),
    [DELETE]: json(200, {}),
  });
  const res = await run(request({ appleCode: "code-1" }), s);
  assert.equal(res.status, 200);
  assert.deepEqual(s.keys(), [WHO, TOKEN, DELETE, REVOKE]);
  const traded = new URLSearchParams(s.sent[1]!.init!.body as string);
  assert.equal(traded.get("code"), "code-1");
  assert.equal(traded.get("client_id"), "app.test");
  assert.equal(traded.get("client_secret"), "client-secret");
  assert.equal(traded.get("grant_type"), "authorization_code");
  const revoked = new URLSearchParams(s.sent[3]!.init!.body as string);
  assert.equal(revoked.get("token"), "apple-refresh");
  assert.equal(revoked.get("token_type_hint"), "refresh_token");
});

Deno.test("another Apple ID's code deletes nothing", async () => {
  const s = server({
    [WHO]: USER,
    [TOKEN]: json(200, {
      id_token: idToken("someone-else"),
      refresh_token: "r",
    }),
  });
  const res = await run(request({ appleCode: "code-1" }), s);
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { error_code: string }).error_code, "other_apple_id");
  assert.deepEqual(s.keys(), [WHO, TOKEN]);
});

Deno.test("Apple failing doesn't stop the deletion", async () => {
  const failures: Record<string, () => Response>[] = [
    { [TOKEN]: json(400, { error: "invalid_grant" }) },
    {
      [TOKEN]: json(200, {
        id_token: idToken("apple-sub-1"),
        refresh_token: "r",
      }),
      [REVOKE]: json(500, {}),
    },
    {
      [TOKEN]: () => {
        throw new Error("offline");
      },
    },
  ];
  for (const apple of failures) {
    const s = server({ [WHO]: USER, ...apple, [DELETE]: json(200, {}) });
    const res = await run(request({ appleCode: "code-1" }), s);
    assert.equal(res.status, 200);
    assert.ok(s.keys().includes(DELETE));
  }
  // Without the Apple secrets the code is skipped.
  const s = server({ [WHO]: USER, [DELETE]: json(200, {}) });
  assert.equal((await run(request({ appleCode: "code-1" }), s, { ...ENV, apple: null })).status, 200);
  assert.deepEqual(s.keys(), [WHO, DELETE]);
});

Deno.test("a dead or missing sign-in deletes nothing", async () => {
  const none = server({});
  const res = await run(request({}, ""), none);
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { error_code: string }).error_code, "session_not_found");
  assert.deepEqual(none.keys(), []);
  for (const status of [401, 403]) {
    const s = server({ [WHO]: json(status, { msg: "bad token" }) });
    assert.equal((await run(request({}), s)).status, 401);
    assert.deepEqual(s.keys(), [WHO]);
  }
});

Deno.test("a user deleted already counts as deleted; other failures say so", async () => {
  const again = server({
    [WHO]: USER,
    [DELETE]: json(404, { msg: "User not found" }),
  });
  assert.equal((await run(request({}), again)).status, 200);
  const broken = server({
    [WHO]: USER,
    [DELETE]: json(500, { msg: "oops" }),
  });
  assert.equal((await run(request({}), broken)).status, 502);
  const down = server({ [WHO]: json(503, {}) });
  assert.equal((await run(request({}), down)).status, 502);
  assert.equal((await handle(new Request("https://x", { method: "GET" }), ENV, server({}).fetch)).status, 405);
  const unset = await handle(request({}), { ...ENV, secretKey: "" }, server({}).fetch);
  assert.equal(unset.status, 500);
});

Deno.test("a service role key also goes as the bearer", async () => {
  const s = server({ [WHO]: USER, [DELETE]: json(200, {}) });
  await run(request({}), s, { ...ENV, secretKey: "eyJservice" });
  assert.deepEqual(s.sent[1]!.init!.headers, {
    apikey: "eyJservice",
    Authorization: "Bearer eyJservice",
  });
});

Deno.test("reads its settings from the environment", () => {
  const env = envFrom(
    (name) =>
      ({
        SUPABASE_URL: "https://project.supabase.co/",
        SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}',
        SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}',
        APPLE_TEAM_ID: "T",
        APPLE_KEY_ID: "K",
        APPLE_PRIVATE_KEY: "P",
      })[name],
  );
  assert.equal(env.supabaseUrl, "https://project.supabase.co");
  assert.equal(env.secretKey, "sb_secret_x");
  assert.equal(env.publishableKey, "sb_publishable_x");
  assert.deepEqual(env.apple, {
    teamId: "T",
    keyId: "K",
    privateKey: "P",
    clientId: "io.github.charliespy.friends",
  });
  assert.equal(envFrom(() => undefined).apple, null);
});

Deno.test("the client secret is an ES256 JWT Apple can check", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const body = btoa(String.fromCharCode(...pkcs8));
  // As pasted into a secret: the PEM, with its line breaks written as \n.
  const pem = `-----BEGIN PRIVATE KEY-----\\n${body.match(/.{1,64}/g)!.join("\\n")}\\n-----END PRIVATE KEY-----`;
  const jwt = await clientSecret({ ...APPLE_KEY, privateKey: pem }, 1_000);
  const [header, claims, signature] = jwt.split(".") as [string, string, string];
  const decode = (s: string) =>
    Uint8Array.from(
      atob(
        s
          .replace(/-/g, "+")
          .replace(/_/g, "/")
          .padEnd(Math.ceil(s.length / 4) * 4, "="),
      ),
      (c) => c.charCodeAt(0),
    );
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decode(header))), {
    alg: "ES256",
    kid: "KEY1234567",
  });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decode(claims))), {
    iss: "TEAM123456",
    iat: 1_000,
    exp: 1_300,
    aud: "https://appleid.apple.com",
    sub: "app.test",
  });
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    pair.publicKey,
    decode(signature),
    new TextEncoder().encode(`${header}.${claims}`),
  );
  assert.ok(ok);
});

Deno.test("a failed deletion leaves Apple untold", async () => {
  const s = server({
    [WHO]: USER,
    [TOKEN]: json(200, { id_token: idToken("apple-sub-1"), refresh_token: "r" }),
    [DELETE]: json(500, { msg: "oops" }),
  });
  assert.equal((await run(request({ appleCode: "code-1" }), s)).status, 502);
  assert.deepEqual(s.keys(), [WHO, TOKEN, DELETE]);
});

Deno.test("an account without an Apple ID never revokes another Apple ID's grant", async () => {
  const s = server({ [WHO]: json(200, { id: "user-1", identities: [] }), [DELETE]: json(200, {}) });
  assert.equal((await run(request({ appleCode: "code-1" }), s)).status, 200);
  assert.deepEqual(s.keys(), [WHO, DELETE]);
});

Deno.test("odd bodies are read as no Apple code", async () => {
  for (const body of ["null", "[]", "not json", '{"appleCode":5}']) {
    const s = server({ [WHO]: USER, [DELETE]: json(200, {}) });
    const req = new Request("https://x/functions/v1/delete-account", {
      method: "POST",
      headers: { Authorization: "Bearer access-1" },
      body,
    });
    assert.equal((await run(req, s)).status, 200, body);
    assert.deepEqual(s.keys(), [WHO, DELETE]);
  }
  // Auth answering something that isn't JSON is a failure with the usual shape.
  const s = server({ [WHO]: () => new Response("<html>", { status: 200 }) });
  const res = await run(request({}), s);
  assert.equal(res.status, 502);
  assert.equal(((await res.json()) as { error_code: string }).error_code, "auth_unavailable");
});

Deno.test("a user deleted already counts as deleted", async () => {
  const s = server({
    [WHO]: json(403, { error_code: "user_not_found", msg: "User from sub claim in JWT does not exist" }),
  });
  const res = await run(request({}), s);
  assert.equal(res.status, 200);
  assert.deepEqual(s.keys(), [WHO]);
});
