# Sune production deployment

Updated 2026-10-09. Public origin: `https://sune-web.pages.dev`.

## Runtime and database

```text
Browser → Cloudflare Pages sune-web
  music → existing streamed byte-range handler
  /auth, /api, /mcp, /healthz, /readyz
    → private SUNE_API service binding → sune-api Worker
      → Hyperdrive sune-production → Neon sune_production
      → fixed Discord OAuth2/token/profile endpoints
```

`workers_dev: false` and `preview_urls: false` keep the backend private. Both
gateway and backend require the canonical HTTPS origin. Pages previews have no
production service binding. The gateway replaces the forwarding IP header and
preserves separate cookies and redirects. Browser database credentials/CORS are
unnecessary. Callback failures return to sign-in with an allowlisted error code;
OAuth code/state do not appear in that destination.

Production database **sune_production** uses role **sune_runtime**. Development
database **users** and Neon Auth remain unchanged. They share the existing Neon
branch/compute; this separates application data, not infrastructure or backups.

Explicit runtime grants cannot create objects, migrate, modify/delete audit rows,
create databases/roles or bypass RLS. Owner credentials stay outside Workers.
Row locks need UPDATE permission on a column; users.id and
memberships.workspace_id grants support the existing locking code. Future routes
need a deliberate grant review; there is no automatic grant on future tables.

Hyperdrive caching is disabled so session revocation and permissions stay fresh.
Origin TLS is `verify-full` with the publicly trusted ISRG Root X1 CA. The setup
checks its fingerprint before upload; no CA private key is used. The origin pool
limit is five. Direct setup connections verified TLS and SCRAM-SHA-256-PLUS;
Hyperdrive's own SCRAM negotiation is not claimed from that observation.

## Worker adapter

Fastify's asynchronous plugin boot did not run unchanged in workerd. The small
`fetch-router.ts` adapter implements the route/hook/cookie/schema subset used by
Sune, while reusing the domain SQL, OAuth logic and route definitions. Local Node
execution retains Fastify. Production has no Node listening server.

Build time produces 8 validators and 18 serializers. Requests compile no schema
or client code. Startup uses static data only. Each request owns its application
and pg pool (maximum two connections); AsyncLocalStorage separates concurrent
requests and `waitUntil` closes pools. Hyperdrive provides the durable origin pool.

Workers does not implement fetch `redirect: error`. Its Discord transport uses
`manual`; the shared bounded fetch rejects every 3xx without following it or
forwarding credentials. Access/refresh tokens are discarded. Sune cookies are
host-only, HttpOnly, Secure and SameSite=Lax; session IDs are hashed in the DB.
Mutations require exact Origin and session CSRF. The UI keeps CSRF in memory only.

Cloudflare bindings limit each hashed client IP to 120 requests/minute and each
OAuth route to 10/minute. These are approximate per-location limits, not global
quotas. Missing limiter/service fails closed. Automatic Worker observability and
application logs are disabled in this release to avoid OAuth URL logging.

## Discord and private configuration

Application ID: `1558007339959848970`. Register this production redirect:

```text
https://sune-web.pages.dev/auth/callback
```

Keep the local redirect for local testing. First sign-in creates a Sune account,
not a Minecraft connection, MCP grant or workspace role derived from Discord.

Ignored files: `.env.setup` (migration credential), `.env.discord` (local Discord),
`.env.production` (runtime credential and persistent keys), and
`.local/worker-secrets.json` (only three Worker secrets). Never include these in
Git/Pages. Git ignore does not encrypt files; limit access on the machine.

From `backend/`:

```powershell
npm ci --ignore-scripts
npm test
npm run worker:test
node dist/scripts/production-database.js
node scripts/cloudflare-prepare.mjs
npx wrangler deploy --secrets-file .local/worker-secrets.json
```

Provisioning targets only the named production database and refuses an unknown
role or mismatched Hyperdrive. Existing keys persist across redeploys. Do not
delete private files as a routine reset or edit applied migrations. Wrangler OAuth
needs account/user read, Pages write, Workers/scripts write and SSL certificates
write to upload the public CA. Direct uploads are explicit; Git pushes do not
deploy. Pages instructions: `sune-preview/DEPLOY_CLOUDFLARE.md`.

## Access PostgreSQL

In Neon Console, select the existing project/branch → **SQL Editor** → database
**sune_production**, with the owner role for administration. Examples:

```sql
SELECT id, display_name, created_at FROM public.users ORDER BY created_at DESC;
SELECT count(*) FROM public.sessions WHERE revoked_at IS NULL AND expires_at > now();
SELECT name, checksum, applied_at FROM public.schema_migrations;
```

For database tools, select production in Neon's Connect dialog and store the
credential locally. Do not paste session/CSRF/credential rows into chat or put
owner credentials in frontend/Worker variables.

## Verification and remaining scope

Worker version `bf8dac67-8370-4bb4-a4b4-0b616cf5163d` and Pages release
`41c7cb25` were published on 2026-10-09. Public health/readiness/providers return
200; an anonymous session returns 401. OAuth start returns a Discord 302 with
browser-bound state and a Secure/HttpOnly flow cookie. Invalid callbacks recover
to the account view. Preview API access returns 403; audio ranges remain 206.
Published frontend files match source. Headless navigation reached Discord but
did not confirm its consent UI. The user separately completed real production
consent, confirmed the Discord name/logout button, then confirmed successful
logout and sign-in again. No profile, cookie or CSRF values were captured in
documentation/logs.

53 Node/PostgreSQL and 6 workerd/PostgreSQL tests pass. workerd tests use an
isolated local database and mock Discord: code exchange, separate cookies,
cancellation/failure, schemas, tenant isolation, CSRF, idempotency, ETag,
concurrent sessions, logout and request limits. All 11 audio cases are retained;
gateway tests verify service routing and callback recovery.

The pinned toolchain was then patched to Wrangler 4.149.0 and Miniflare
5.20261006.1-alpha, updating the transitive sharp package to 0.35.5. Full npm
audit reports zero known advisories; all six workerd/PostgreSQL cases passed
again. This changes deployment/test tooling, with no application source change
or production secret rotation.

Live Minecraft/MCP transport, host enrollment, operations, approvals and billing
remain unimplemented. Frontend server views are samples. Expired sessions are
rejected; scheduled retention, backup restore drills, sanitized monitoring and
global abuse controls are follow-up operational work.
