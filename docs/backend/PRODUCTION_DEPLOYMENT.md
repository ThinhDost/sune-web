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

In this deployed release, Minecraft/MCP and host enrollment are unavailable and
frontend server views are samples. In source, lifecycle/MCP/connector and API
dashboard are now implemented and tested locally. Operations/approvals and
credential renewal/rotation remain follow-up work; billing is deferred. Expired
sessions are rejected; scheduled retention, backup restore drills, sanitized
monitoring and global abuse controls are follow-up operational work.

## Unpublished read-only MCP candidate — 2026-10-10

The candidate is concrete and locally verified; it has not changed production.
See [LIVE_WORKSPACE.md](LIVE_WORKSPACE.md) for frontend and connector evidence.
Source keeps `MCP_ENABLED=false` and has no production `OAUTH_KV` binding.
Production changes require a corresponding user request under the root AGENTS.md.

After that authorization, use this order:

1. Confirm the existing Cloudflare account/project/Worker and Neon
   `sune_production` targets. Verify a recoverable database backup/restore point
   and record the current Worker/Pages release before mutations. Do not seed
   fixtures or change the development database.
2. Build the pinned source, then run `node dist/scripts/production-database.js`
   to apply immutable migrations 002–004 and the reviewed runtime grants.
   Verify migration checksums and runtime privileges without exposing private
   rows. These migrations add fields/tables compatible with the old release;
   do not edit them or drop customer data as a rollback.
3. Reuse a dedicated OAuth KV namespace if one exists for this application;
   otherwise create `sune-agent-oauth` with `wrangler kv namespace create`.
   Add its returned ID as the `OAUTH_KV` binding in `kv_namespaces`, and enable
   `vars.MCP_ENABLED="true"`. Keep preview environments isolated. Existing
   Discord/session/cursor keys persist; KV holds OAuth material and is never
   copied to frontend assets. Check account KV permissions and capacity first;
   a paid upgrade is not implicitly authorized.
4. Deploy `sune-api` with its existing private service binding, Hyperdrive TLS
   and secrets. Smoke-test Discord, session, health and MCP discovery before
   publishing Pages. A ready instance needs real connector data, not a seed.
5. Build the standalone connector and a fresh Pages bundle. Verify OAuth and
   discovery route coverage, bundle SHA256, absence of private files, and the
   exact preserved playlist contents. Upload Pages only after the backend is
   healthy. Git pushes alone do not publish this project.
6. With the user/operator, enroll the authorized local Minecraft test host,
   check/register it and activate one scoped instance. Add its endpoint to
   Antigravity CLI 1.3.3 and let the user complete Sune OAuth consent. Verify
   status/players, dashboard agreement and revoke denial without reading or
   recording the client's token store. Keep client compatibility marked
   unverified until this succeeds; do not weaken OAuth to make a test pass.

Stop promotion on a failed check. To contain a problem, disable MCP and restore
the prior Worker/Pages releases while preserving database additions and private
keys; separately revoke any affected connector/grants if needed. Do not claim a
production read-only MVP until the real client flow succeeds. This rollout does
not add administrative commands, payments, renewal, load testing or restore
drills; those remain explicit later milestones.
