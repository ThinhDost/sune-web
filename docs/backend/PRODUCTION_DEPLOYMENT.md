# Sune production deployment

Updated 2026-10-10. Public origin: `https://sune-web.pages.dev`. Read-only MCP is deployed; the user confirmed real Antigravity consent/status/player reads. The user also confirmed new CLI requests are denied after grant revocation and dashboard data still matches.

## Runtime and database

```text
Browser → Cloudflare Pages sune-web
  music → existing streamed byte-range handler
  /auth, /api, /mcp, /oauth, OAuth discovery, /healthz, /readyz
    → private SUNE_API service binding → sune-api Worker
      → Hyperdrive sune-production → Neon sune_production
      → fixed Discord OAuth2/token/profile endpoints
      → dedicated OAuth KV (Agent clients/tokens)
Minecraft → private RCON → Node 24 connector → HTTPS reports → Worker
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

Build time produces 20 validators and 27 serializers. Requests compile no schema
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

## Discord foundation release history — 2026-10-09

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

That foundation release did not include live Minecraft/MCP or host enrollment.
The read-only rollout below supersedes that limitation. Operations/approvals,
credential renewal/rotation, scheduled retention, sanitized monitoring and global
abuse controls remain follow-up work; billing is deferred.

## Read-only MCP rollout — 2026-10-10

The user explicitly requested this rollout. Source milestone `c44c48b` added
the live workspace and downloadable connector. Production now has migrations
001–004, reviewed runtime privileges, `MCP_ENABLED=true` and dedicated KV
`sune-agent-oauth` bound as `OAUTH_KV`. Existing Discord/session/cursor keys were
preserved; development database `users` and Neon Auth were untouched. No fixtures,
administrative commands, billing or paid-plan upgrade were introduced.

| Resource | Recorded deployment |
| --- | --- |
| Worker before rollout | `bf8dac67-8370-4bb4-a4b4-0b616cf5163d` |
| Pages before rollout | `c548349e-0f65-4930-b16c-ec69a8269f2c` |
| Initial read-only Worker | `6047f298-6c4f-4c7f-892b-e8871d18869f` |
| Current Worker, browser OAuth fix | `730cbcdb-aaf7-411d-90ea-2216fafc8699` |
| Read-only Pages | `a77d72fa.sune-web.pages.dev` (canonical origin unchanged) |

Before migrations, a one-time foundation snapshot captured 16 tables/6 rows in
a read-only consistent transaction. The saved artifact was reread and restored
into isolated loopback PostgreSQL; exact row JSON was compared. Private files
and verification proof stay under `backend/.local/backups` with Windows ACLs,
outside Git/Pages. `scripts/backup-foundation-production.mjs` refuses any schema
history beyond 001 and is not a general current-database backup command. This
checks recovery of foundation application data, not all Neon roles/infrastructure,
continuous/offsite backup or restoration of later customer data.

Migration checksums and runtime grants were verified through the restricted
connection. Direct database setup negotiated verified TLS 1.3 and
SCRAM-SHA-256-PLUS. Hyperdrive keeps caching disabled and TLS verify-full.
The current upload is 4093.28 KiB raw / 716.49 KiB gzip; measured Worker startup
is 80 ms. These observations do not establish sustained production capacity.

Pages packaging included 137 files and the unchanged playlist/art assets, with
OAuth/discovery routes and no private configuration. Six published asset hashes
matched source. Public health/readiness/providers returned 200, anonymous session
and MCP returned 401, discovery returned 200 JSON, preview API returned 403, and
audio range returned 206. Ten anonymous production Chrome layout cases passed
(desktop EN/light and phone VI/dark, five routes), with no JavaScript error,
overflow or accidental sample fallback. This is not authenticated browser QA.

The user saved a short-lived enrollment code locally, then checked/registered
the connector and confirmed a ready instance. The published standalone artifact
(SHA256 `6cd7eba0b2a857d1cbcb9e5d1cfdaf3d2548b7bfc88b81cf9316a151b58b5185`)
enrolled and uploaded actual loopback RCON observations over production HTTPS.
It observed zero players. Minecraft and connector are bounded test processes on
Windows; stopping them makes observations stale. This is independent of PikaMC.

### Browser OAuth correction

Antigravity CLI 1.3.3 was given an instance endpoint without static bearer headers.
The user reported `csrf_rejected` during Authenticate. A Chrome/workerd regression
reproduced the cause: `Referrer-Policy: no-referrer` makes native HTML form POSTs
send `Origin:null`. Consent HTML now uses `same-origin`; redirects, errors,
discovery and token/MCP responses retain `no-referrer`. Exact Origin and session
CSRF remain required, including rejection of missing/null/foreign Origin even
with the correct token. CSP permits only Sune and the validated callback origin;
Chrome otherwise blocks the post-consent redirect with `form-action 'self'`.

The final suite passed 13 workerd/PostgreSQL cases, including Chrome form submission
to a real loopback callback, absence of a cross-origin Referer, PKCE exchange and
MCP read. One real-Minecraft test was skipped in that run because the separate
production connector test already owned its ports; the preceding milestone ran
that test successfully. Earlier Node suite: 72 passing cases. Post-deploy public
health/session/discovery/anonymous-consent checks passed again. After the fix,
the user confirmed real Antigravity Authenticate and status/player reads, with
zero players on the authorized local host. This is user-reported client evidence,
separate from automated tests; no code/cookie/token store was captured. The user subsequently
confirmed new CLI requests are denied after grant revocation, while the dashboard
shows the same server, zero players and fresh data. The supplied screenshot agrees.
See [acceptance evidence and limits](READONLY_ACCEPTANCE.md).

To rerun the Chrome case, set `SUNE_PLAYWRIGHT_MODULE` to an installed Playwright
ES module file URL, with Chrome installed, then run `npm run worker:test`. Without
that environment variable the browser case is explicitly skipped. Tests use
disposable local sessions/database; never supply actual browser cookies or read
the client's OAuth token store.

### Containment and remaining scope

To contain a problem, disable MCP and restore the recorded Worker/Pages releases
while preserving migrations and private keys; revoke affected connector/grants
if needed. Do not drop customer data or restore an old snapshot over production
as a routine rollback. Renewal/rotation, scheduled retention,
sanitized monitoring, a broader backup plan, multi-host integration and load tests
remain. This release has no administrative execution or payments.

### Source successor: connector rotation, not rolled out

Migration 005, scoped runtime grants, identity/rotation routes and the renewed
standalone connector are now implemented and locally verified. See
[the rotation contract and rollout order](CONNECTOR_ROTATION.md). Production
recorded above remains migrations 001–004 and the 8,343-byte connector release.
The 16,693-byte source candidate requires database/grants and Worker updates
before Pages publishes it. No production migration, secret upload or deployment
was performed for this source milestone. Foundation-only backup tooling cannot
back up the current schema; prepare and restore-test a current backup before
any requested migration 005 rollout.

### Source successor: approved operations, not rolled out — 2026-10-12

Migration 006 adds explicit OAuth write consent and individually approved broadcast/save
operations with a durable PostgreSQL outbox, connector journal and typed outcomes.
See [contracts, dataflow, boundaries and rollout requirements](APPROVED_OPERATIONS.md).
The source connector now includes rotation and opt-in approved writes: 26,301 bytes,
SHA256 `e8fcc4a41f3d0722f10aa62ef34a66da6270f897d26715364781b3d2f1452563`.
Default host writes remain off and write policies remain blocked; existing grants
remain read-only. No resource provisioning, migration, secret upload or publish
was performed for this milestone. Production above remains migrations 001–004
and its recorded 8,343-byte artifact. Back up/rehearse restore of the full current
schema before a requested 005/006 rollout; foundation-only backup tooling is insufficient.

### Source successor: operations foundation, not rolled out — 2026-10-12

[Application backup/restore and operator runbook](OPERATIONS_RUNBOOK.md) now supports
the current production prefix (23 tables/four migrations) and source prefix
(28 tables/seven migrations), with authenticated encryption, saved-file rehearsal,
schema/row/sequence checks and recovery quarantine. Migration 007 adds maintenance
indexes; separate operator roles support dry-run/bounded cleanup and aggregate
health. Validation used only disposable loopback databases: 102 Node tests, a
final focused 10-case operator run and 13 compiled workerd cases passed. No real
production capture, retention deletion, role provisioning, schema migration,
secret upload or deployment was performed. The public artifact/version above
remains unchanged. Before rollout, capture and rehearse an authorized current
snapshot with a matching PostgreSQL major and establish off-machine archive/key
custody; then explicitly apply 005–007/grants and publish compatible releases.


## Capacity and isolated scheduled operations candidate — 2026-10-15

Source only: migration 008 adds two admission tables (30 public tables/eight migrations). Runtime grants and authenticated API/connector/actual MCP callback gates are integrated. Existing 001–004 production is unchanged; 005–008 require deliberate compatible rollout. [Capacity contract](CAPACITY_LIMITS.md).

A separate operations Worker has scheduled-only entry, disabled/observe defaults, a bundled manifest and a dedicated direct-Neon TLS operator secret. It never uses runtime API credentials/Hyperdrive, migrates schemas or exposes restore. Session locks prevent scheduler overlap; cleanup is bounded and explicit, health output aggregate. [Configuration and limitations](SCHEDULED_OPERATIONS.md).

Before release: capture/rehearse a current production snapshot, arrange separate archive/key custody, provision restricted operator LOGIN/group roles, apply 005–008/runtime grants, then publish matching API/Pages/connector. Configure/test the operations Worker separately in observe before considering apply. Actual scheduled Neon TLS, external alert delivery, Antigravity write consent and multi-host/load/DR remain unverified. No production deletion, paid service or billing is enabled.

Candidate validation completed 2026-10-16: 136 Node/PostgreSQL tests passed; 14 main workerd cases including native Chrome consent passed, with one real-Minecraft case skipped; isolated scheduled Worker dry-run and 3 workerd cases passed. The final focused restore check verifies nonempty admission state is cleared only in the restored target. Frontend and its pre-existing playlist modification are unchanged.
