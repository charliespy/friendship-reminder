// The account server's Delete Account function (see handler.ts). Deploy it with
// `supabase functions deploy delete-account --no-verify-jwt`: it checks the sign-in itself, so it
// works with Supabase's newer signing keys too.
import { envFrom, handle } from "./handler.ts";

Deno.serve((req) =>
  handle(
    req,
    envFrom((name) => Deno.env.get(name)),
    fetch,
  ),
);
