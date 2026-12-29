# Optional account deployment

The standard build and downloadable player run without an account. This separate build adds email sign-in, private account storage and an OAuth connector. It needs a dedicated HTTPS origin, a dedicated Supabase project and a small Node 24 service. No account or endpoint is provisioned by building.

## Configure a test environment

1. Create an empty project with anonymous sign-ins disabled. Apply [schema.sql](schema.sql) once as the database owner. This creates private documents, revision history, practice preferences, assistant grants and a command queue. Confirm all five tables have row-level security enabled. Documents, commands and preferences participate in Realtime.
2. Set the Auth site URL to the exact studio origin. Enable email codes and include `{{ .Token }}` in the relevant email templates. Enable the OAuth 2.1 server with `/playground.html` as the consent route. It must receive `authorization_id`. Register each assistant's exact callback URL with PKCE. If a client requires dynamic registration, test this on the isolated project before enabling it. Keep other applications off this origin.
3. Configure the same environment for the build and service. Use only the public project URL and publishable key. Never put a service role key or OAuth secret in the client, prompts, logs or ZIP.

Run from the repository root with Node 24 and Python 3 installed.

```sh
npm ci --ignore-scripts
npm run build
npm --prefix cloud ci --ignore-scripts
npm --prefix cloud run check
npm --prefix cloud test
export STUDIO_ORIGIN=https://studio.example.com
export SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
export SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
npm --prefix cloud run build
npm --prefix cloud start
```

Replace the example values with the lowercase project URL and actual settings. Build in a clean checkout. Serve only the resulting `cloud/web/` at the origin root. Keep `cloud/tools.json` next to `server.ts`. Proxy `/mcp`, `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` to the Node process bound to 127.0.0.1 on `PORT` (default 8787). Forward Authorization, allow at least 60 seconds for a command, disable caching and body logging and rate-limit requests per client. Use TLS and disallow framing of the consent page. Set a server-side command retention job, for example in Supabase Cron once a minute with database owner privileges.

```sql
delete from public.fr_commands where created < now() - interval '2 minutes';
```

Open studios also clean up older commands. The database retains 20 document revisions per set. Deleting a set removes its history. Include private backups and retention in the deployment policy.

## Optional Google sign-in

Enable Google only after configuring the [Google provider in Supabase Auth](https://supabase.com/docs/guides/auth/social-login/auth-google). In Google Cloud, create a web OAuth client for the studio origin and register the exact Supabase callback URL shown by the provider settings. Keep the client secret in Supabase. Allow the exact `STUDIO_ORIGIN/playground.html` redirect in Auth. Build with `GOOGLE_SIGN_IN=true` to offer **Continue with Google** alongside email codes. The browser exchanges the authorization code using PKCE. Sign-in and granting an assistant access are separate decisions.

## Use and verify

Signed-out music stays in the browser. Choose **Local** to sign in, then **Copy and continue** to take the current piece to your account or **Keep local** to leave it here. **Account → Import local music** copies all local sets. Original files and local practice settings stay on the device. Account music and practice settings sync separately. Wait for sync before closing a page or signing out.

Add the displayed `/mcp` URL to an assistant that supports Streamable HTTP and OAuth. Check the client and redirect destination before allowing it to read and edit music and control playback. Keep the intended signed-in studio open. With multiple devices open, the first studio to claim a command runs it. Unclaimed requests expire after 30 seconds. After a timeout inspect the latest revision before retrying. Use **Disconnect** to revoke an assistant. Signing out of one studio does not revoke access on another device.

The Node endpoint validates the issuer and client grant. The signed-in studio claims requests, validates the score and applies it through the same controls as the local player. An assistant cannot directly access document or preference tables. [The local database test](cloud.test.mjs) runs on isolated PostgreSQL with simulated Auth claims. Live email, provider registration, actual assistant consent, network loss and multi-device playback must pass the [release checks](../STUDIO-TESTING.md) before making account features available to users.

## Offline browser fixture

From the repository root after building the standard site, the following commands build a disposable account configuration with placeholder values. Playwright intercepts all requests. This checks local isolation, email sign-in, a queued command, its result URL and sign-out with simulated service responses. Set `CHROME` to the Chromium executable if needed. Rebuild with actual environment values before deploying.

```sh
GOOGLE_SIGN_IN=true STUDIO_ORIGIN=https://studio.example.test SUPABASE_URL=https://fretroom-test.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_testkey npm --prefix cloud run build
npm --prefix cloud run test:browser
```
