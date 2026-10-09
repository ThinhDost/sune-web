# Sune backend foundation

Updated 2026-10-09. This is the first implementation of the [SaaS blueprint](../docs/backend/SAAS_BLUEPRINT.md), with a real PostgreSQL schema, authenticated REST API and local integration tests. The existing frontend is unchanged and still uses its own sample data.

## Available now

- Node.js 24, TypeScript, Fastify 5 and PostgreSQL, with exact dependency versions in the lockfile.
- Transactional, checksum-verified migrations; workspaces, memberships, host/server bindings, cached observations, policies, draft MCP instances and private-beta entitlement configuration.
- Server-side sessions, hashed session identifiers, expiry and revocation. Managed OIDC code/PKCE/state/nonce flow is implemented, but a real Google/Discord provider has not been configured or tested.
- Workspace creation with idempotency and audit, owner/admin rename with ETag/If-Match, tenant-scoped reads and signed pagination.
- Explicit local fixtures. Unavailable metrics remain null; stale observations retain the last known sample.
- [OpenAPI 3.1](openapi.json) generated from runtime route schemas. [Implementation status](../docs/backend/IMPLEMENTATION_STATUS.md) distinguishes these routes from the larger proposed contract.

No host network adapter, inbound MCP OAuth/transport, client grants, provisioning, connector, operation worker, approvals, automation or billing is available yet. `/mcp/{instanceId}` returns 501; client configuration returns 503. A draft endpoint is an identifier, not a working MCP service.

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

The local-only sign-in always selects the seeded owner A. It is not Google/Discord sign-in and cannot run with production configuration. Secrets are not required for this exercise. Authentication, cookie and CSRF values stay in your local PowerShell variables; do not share them.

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

Use a dedicated PostgreSQL database. Copy `.env.example` to ignored `.env`, replace local values and URL-encode reserved characters in the database password. Then:

```powershell
npm run build
npm run migrate
npm start
```

`npm start` does not apply migrations or insert sample data. Optional `npm run seed:dev` requires explicit local fixture flags and an empty dedicated database; it refuses to overwrite existing data. Normal configuration disables fixtures and development sign-in.

For managed sign-in, configure the provider's OIDC issuer, client ID and client secret and register the exact callback `PUBLIC_ORIGIN/auth/callback`. The provider must broker Google/Discord and return signed OIDC ID tokens. Identity uses `(issuer, subject)`, without merging accounts by email. Provider secrets belong in local environment configuration or a deployment secret store, never a browser bundle or this repository.

Production requires `NODE_ENV=production`, canonical HTTPS `PUBLIC_ORIGIN`, a persistent random `CURSOR_SIGNING_KEY`, and a separate `OIDC_FLOW_KEY` when OIDC is configured. Each key is 32 random bytes encoded as base64. Development generates temporary keys if absent, so old cursors and pending login flows expire after restart. Remote PostgreSQL requires verified TLS; URL query parameters overriding TLS are rejected. Supply a trusted CA through the runtime trust configuration when the database uses a private CA; do not disable certificate checks.

The production target is Cloudflare Workers + managed PostgreSQL; see the [selected deployment plan](../docs/backend/WORKERS_POSTGRES_PLAN.md). The Neon development database now has the foundation tables; [setup verification and commands](../docs/backend/NEON_DATABASE_SETUP.md) distinguish this from a Workers deployment. This Node service remains the verified local foundation/direct migration runner. Runtime workspace creation uses a principal row lock; first login uses the identity unique constraint/savepoint. Migration/fixture tools use advisory locks only on direct administration/local connections, never Hyperdrive. Cloudflare Pages and its audio Worker remain unchanged.

After building, `npm run neon:check` reads ignored `.env.setup` and performs a verified-TLS, read-only metadata check. `npm run neon:migrate -- --database TEN_DATABASE` requires the confirmed development database name and applies migrations only to an empty or recognized Sune public schema. It preserves other schemas, does not seed fixtures, and never prints the connection string/password. Administration credentials must not become the Worker runtime role.

Before exposing the service, configure the provider, edge-to-origin protection, database runtime/migration roles, secret storage, session/flow retention, backups and shared rate limits. The current in-memory rate limiter applies per process; forwarded IP headers are not trusted. Membership roles currently apply to all servers within a workspace; individual server grants are a later extension. Audit is recorded atomically with workspace mutations, but database permissions have not yet been hardened to make it append-only.

See [knowledge.md](../knowledge.md) for the beginner-friendly explanation and [required live inputs](../docs/backend/IMPLEMENTATION_STATUS.md#inputs-needed-for-the-next-phase).
