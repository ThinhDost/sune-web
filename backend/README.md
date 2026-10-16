# Sune backend

Staging 2026-10-16: isolated API/Pages/Neon migrations 001–008 are deployed; Discord login/logout and the local connector are verified. The observe-only cloud scheduler has two healthy invocations. Antigravity staging authentication and real server/player reads are confirmed. Connector rotation 1→2 passed API/report checks and the user confirmed continued Agent reads without reauthentication; revocation rejects fresh Agent calls and the legacy connector also reports correctly to the new API. The user confirmed fresh dashboard data after revocation. Staging A–B is accepted within the recorded scope; production backup reader/custody preparation is next. Production remains read-only 001–004. See [acceptance evidence](../docs/backend/STAGING_ACCEPTANCE.md).

Updated 2026-10-12. Discord sign-in, lifecycle APIs, Agent OAuth/MCP and the [read-only outbound connector](../docs/backend/CONNECTOR_PROTOCOL.md) are deployed to Cloudflare/Neon. Default dashboard/setup routes use the API; samples require explicit demo mode. The user enrolled the local Minecraft host, activated a ready instance and confirmed real Antigravity authentication/status/player reads with zero players. The user also confirmed grant revocation denies new CLI requests and the dashboard retains fresh matching data. Billing is deferred at the user's request.

## Available now

Source also includes [connector rotation and recovery](../docs/backend/CONNECTOR_ROTATION.md), migration 005: auto-renewal, pending-secret recovery after lost responses, append-only machine events, database clock validation and bounded delivery backoff. **This source change is not deployed**; production still has migrations 001–004. Update database/grants and Worker before distributing the new connector artifact.

[Approved operations](../docs/backend/APPROVED_OPERATIONS.md), migration 006, now adds typed broadcast/save proposals, separate OAuth write consent, admin decisions, a PostgreSQL transactional outbox and connector crash receipts. Host writes default off, policies default blocked and every request needs approval. The existing permissions page can review/approve/reject exact proposals and update those two policies. Restart/stop/raw console and billing remain absent. **005/006 and these frontend/connector changes are source only, not published.** See [knowledge.md](../knowledge.md#21-thao-tác-quản-trị-có-phê-duyệt-dataflow-và-hàng-đợi-bền-vững--2026-10-12) for the Vietnamese explanation.

[Operations foundation](../docs/backend/OPERATIONS_RUNBOOK.md), source migration 007, adds encrypted full-application snapshots, saved-file restore rehearsal with credential/job quarantine, separate operator grants, dry-run/bounded retention and aggregate status. The original 007 milestone supported seven migrations and the four-migration production schema; current backup supports eight source migrations, refuses drift/nonempty restore targets and preserves bigint. No production capture/deletion, scheduler or deployment is activated. The previous estimate was 85%; [current progress](../docs/backend/PROGRESS.md) is about 88% after the source additions below. Knowledge chapter 22 explains the stack, dataflow and security reasons.

- Node.js 24, TypeScript, Fastify 5 and PostgreSQL, with exact dependency versions in the lockfile.
- Cloudflare Workers uses the same routes through a Fetch adapter and precompiled schemas, with a restricted Neon role, cache-disabled Hyperdrive and verified origin TLS. See [production deployment](../docs/backend/PRODUCTION_DEPLOYMENT.md).
- Transactional, checksum-verified migrations; workspaces, memberships, host/server bindings, cached observations, policies, draft MCP instances and private-beta entitlement configuration.
- Server-side sessions, hashed session identifiers, expiry and revocation. Direct Discord OAuth2 uses Authorization Code, browser-bound single-use state and server-side profile retrieval. Managed OIDC code/PKCE/state/nonce remains an alternative; both providers cannot be enabled together. 53 tests pass with mocked Discord; the user also completed real local consent and confirmed their Sune session JSON.
- Workspace creation with idempotency and audit, owner/admin rename with ETag/If-Match, tenant-scoped reads and signed pagination.
- Admin-only connection drafts/checks/cancellation/revocation, verified server registration/rename and draft/suspend/revoke instance APIs. Quota, current membership and binding races are checked transactionally. Missing host adapter produces a failed check, never simulated readiness.
- Explicit local fixtures. Unavailable metrics remain null; stale observations retain the last known sample.
- [OpenAPI 3.1](openapi.json) generated from runtime route schemas. [Implementation status](../docs/backend/IMPLEMENTATION_STATUS.md) distinguishes these routes from the larger proposed contract.

The [Agent OAuth/MCP gateway](../docs/backend/AGENT_OAUTH_MCP.md) has explicit consent/PKCE, resource-bound grants, replay guards, admin revocation and SDK transport. Production is still read-only, with `MCP_ENABLED=true`, dedicated `OAUTH_KV` and migrations 001–004. Node's ordinary local runner still has no OAuth KV handler. A draft endpoint alone does not establish a host connection. The Node connector enrolls once, reads private RCON with a fixed `list` command and uploads authenticated observations every ten seconds. New source additionally polls approved jobs when the operator enables writes. The previous operations milestone recorded 102 Node/PostgreSQL tests and 13 workerd cases. Current verification reaches 136 Node/PostgreSQL tests, 14 main Worker cases with Chrome consent and three isolated scheduled Worker cases. The preceding write milestone separately verified both approved commands with the same standalone artifact on Minecraft and its Chrome approval UI. Shared limits and the scheduled operations source are implemented below; actual rollout, scheduled production operation, alert delivery, real/off-machine DR and multi-host/load remain follow-ups; see [release evidence](../docs/backend/PRODUCTION_DEPLOYMENT.md).

## Shared capacity and scheduled operations — source candidate

Migration 008 adds shared database admission for API, actual MCP tool callbacks and regular connector traffic. Source has 30 tables/eight migrations; recovery quarantine clears admission state. See [technical limits](../docs/backend/CAPACITY_LIMITS.md). An [isolated scheduled Worker](../docs/backend/SCHEDULED_OPERATIONS.md) reuses retention/status through a bundled manifest, separate direct-Neon TLS credentials and effective role/ownership checks. It defaults disabled/observe; no external alert delivery, production schedule or deletion is enabled.

Build with `npm run operations:worker:build`; run compiled workerd checks with `npm run operations:worker:test`. Source progress is roughly 88% of the agreed private beta, not production coverage. Last recorded production remains read-only 001–004; 005–008 await rollout. Knowledge chapters 23–24 explain architecture/dataflow/security. Earlier sections record historical results.

## Real Minecraft connector test on Windows

`npm run connector:build` creates the standalone Node 24 download under frontend assets; no npm/PostgreSQL installation is needed on a customer host for that file. The [live workspace](../docs/backend/LIVE_WORKSPACE.md) calls the API and keeps samples only in explicit demo mode. The public frontend and previous connector artifact are published; the new source artifact requires migration 005/Worker rollout first. The previous public artifact enrolled and uploaded actual RCON observations over production HTTPS; the user confirmed Antigravity CLI OAuth and status/player reads.

See [the connector contract and setup](../docs/backend/CONNECTOR_PROTOCOL.md). From `backend`, run `scripts/Initialize-Minecraft-Test.ps1`; personally read the EULA and edit its local file if you agree, then run the script with `-Download` and `npm run minecraft:test`. The test uses a private Java 21 runtime and dedicated world on loopback, verifies checksums, creates temporary PostgreSQL/workerd services and stops its owned Minecraft process afterward. It neither uses PikaMC nor changes global Java/PATH/firewall. Downloads/settings/worlds stay ignored in `.local`. Normal tests skip the real-Minecraft case unless explicitly enabled.

## First local run — no credentials or Docker required

Install Node.js 24. From the repository root:

```powershell
Set-Location .\backend
npm ci --ignore-scripts
npm run dev:local
```

The command explicitly enables fixtures on `127.0.0.1:4300`, starts a dedicated PostgreSQL instance using the development-only `embedded-postgres` package, applies migrations and seeds two isolated sample workspaces. It does not read `.env`, use an existing database, connect to Minecraft or modify the frontend. Open **http://127.0.0.1:4300/healthz** to see a real API response. Stop with Ctrl+C. Each run creates a fresh database under ignored `.local/`; data directories are retained for inspection, not reused as durable application storage. PostgreSQL binaries are also development dependencies, not deployed production services. Do not run the local demo as root on Linux.

Use another terminal to try authenticated reads on Windows:

```powershell
$suneOrigin = 'http://127.0.0.1:4300'
Invoke-RestMethod -Method Post -Uri "$suneOrigin/auth/dev-login" `
  -Headers @{ Origin = $suneOrigin } -ContentType 'application/json' -Body '{}' `
  -SessionVariable suneSession
$suneIdentity = Invoke-RestMethod -Uri "$suneOrigin/api/v1/session" -WebSession $suneSession
$suneWorkspaceId = $suneIdentity.data.workspaces[0].id
Invoke-RestMethod -Uri "$suneOrigin/api/v1/workspaces/$suneWorkspaceId/servers" -WebSession $suneSession
```

The local-only sign-in always selects the seeded owner A. It is not Google/Discord sign-in and cannot run with production configuration. Secrets are not required for this exercise. Authentication, cookie and CSRF values stay in your local PowerShell variables; do not share them. Approved dispatch is restricted to verified real connector bindings, never seeded sample servers.

## Verify or change code

```powershell
npm run build
npm run openapi
npm test
npm audit
```

Tests create a fresh PostgreSQL cluster on a free loopback port with a random password, apply migrations and exercise the API with different users. They ignore production environment credentials. They stop their cluster afterwards and retain its dedicated temporary directory. Native PostgreSQL processes are necessary; a restricted execution environment may need permission to launch them. On Linux run as a non-root user. macOS/Linux packages may need their own reviewed symlink setup if installed with `--ignore-scripts`; the verified environment for this release is Windows x64.

Regenerate `openapi.json` after changing schemas; tests check it against runtime output. Applied migrations must never be edited: add a new numbered migration after releasing the foundation.

## Your own local or production database

### Test direct Discord locally

Fill private `backend/.env.discord` with `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`, and register `http://127.0.0.1:4300/auth/callback` in Discord Portal. From `backend`, run `npm run dev:discord`, then open `http://127.0.0.1:4300/auth/login?returnTo=%2Fapi%2Fv1%2Fsession`. You complete Discord consent; success returns your Sune session JSON. Keep session/CSRF values private. This runner creates a fresh loopback database, reads no Neon/application `.env`, seeds no fixtures and exposes no dev-login. Ctrl+C stops it. See the [Discord guide](../docs/backend/DISCORD_OAUTH_SETUP.md).

### Configure the normal Node service

Use a dedicated PostgreSQL database. Copy `.env.example` to ignored `.env`, replace local values and URL-encode reserved characters in the database password. Then:

```powershell
npm run build
npm run migrate
npm start
```

`npm start` does not apply migrations or insert sample data. Optional `npm run seed:dev` requires explicit local fixture flags and an empty dedicated database; it refuses to overwrite existing data. Normal configuration disables fixtures and development sign-in.

For the selected direct Discord sign-in, configure both `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET` and register the exact `PUBLIC_ORIGIN/auth/callback` in Discord Portal. Leave `OIDC_*` blank. For the optional managed OIDC alternative, configure its issuer/client ID/client secret and leave Discord settings blank; it must return signed OIDC ID tokens. Identity uses `(issuer, subject)`, without merging accounts by email. Provider secrets belong in ignored local configuration or a deployment secret store. `/auth/providers` exposes only enabled provider IDs/login paths.

Production requires `NODE_ENV=production`, canonical HTTPS `PUBLIC_ORIGIN`, a persistent random `CURSOR_SIGNING_KEY`, and a separate `OIDC_FLOW_KEY` when either Discord or OIDC is configured. Each key is 32 random bytes encoded as base64; the existing flow-key name is retained for compatibility. Development generates temporary keys if absent, so old cursors and pending login flows expire after restart. Remote PostgreSQL requires verified TLS; URL query parameters overriding TLS are rejected. Supply a trusted CA through the runtime trust configuration when the database uses a private CA; do not disable certificate checks.

The production target is Cloudflare Workers + managed PostgreSQL; see the [selected deployment plan](../docs/backend/WORKERS_POSTGRES_PLAN.md). The Neon development database now has the foundation tables; [setup verification and commands](../docs/backend/NEON_DATABASE_SETUP.md) distinguish this from a Workers deployment. This Node service remains the verified local foundation/direct migration runner. Runtime workspace creation uses a principal row lock; first login uses the identity unique constraint/savepoint. Migration/fixture tools use advisory locks only on direct administration/local connections, never Hyperdrive. Cloudflare Pages and its audio Worker remain unchanged.

After building, `npm run neon:check` reads ignored `.env.setup` and performs a verified-TLS, read-only metadata check. `npm run neon:migrate -- --database TEN_DATABASE` requires the confirmed development database name and applies migrations only to an empty or recognized Sune public schema. It preserves other schemas, does not seed fixtures, and never prints the connection string/password. Administration credentials must not become the Worker runtime role.

Before exposing the service, configure the provider, edge-to-origin protection, database runtime/migration roles, secret storage, session/flow retention, backups and shared rate limits. The current in-memory rate limiter applies per process; forwarded IP headers are not trusted. Membership roles currently apply to all servers within a workspace; individual server grants are a later extension. Audit is recorded atomically with workspace mutations, but database permissions have not yet been hardened to make it append-only.

See [knowledge.md](../knowledge.md) for the beginner-friendly explanation and [required live inputs](../docs/backend/IMPLEMENTATION_STATUS.md#inputs-needed-for-the-next-phase).
