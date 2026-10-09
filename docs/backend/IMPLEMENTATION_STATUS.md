# Backend implementation status

Updated 2026-10-09. The runnable implementation is in [`backend/`](../../backend/README.md). The user has selected Workers + PostgreSQL for production; see [the deployment plan](WORKERS_POSTGRES_PLAN.md). The Node foundation is not yet a Workers deployment. Architecture/blueprint documents describe more features than the implementation provides.

## Implemented foundation

The service runs on Node.js 24 with TypeScript/Fastify and PostgreSQL. Migrations create users/provider identities, sessions, encrypted OIDC login flows, workspaces/memberships, composite tenant-bound connection/server records, cached observations, policies, console entries, draft MCP instances, fixed entitlement configuration, workspace idempotency records and audit events.

There is no client-supplied actor or role. API authentication resolves a stored session; every resource read checks current workspace membership. Rename requires owner/admin. Server policies independently restrict status/player/log reads. Scope failures return 404; missing/expired/revoked sessions return 401. Mutation hooks enforce session CSRF tokens and exact Origin. Workspace creation, membership, entitlement, idempotency and audit commit together; concurrent duplicate requests create one workspace. Rename compares a revision atomically. Reads do not create synthetic observations.

OIDC code + PKCE + state + nonce is implemented using `openid-client`. Flow state is one-time and bound to a browser cookie; verifier/nonce are encrypted in PostgreSQL. Callback claims are validated by the library and identity is bound to issuer/subject. Real provider discovery/login is pending configuration and provider-specific integration tests. No stored user passwords, Google/Discord access tokens or implicit email account linking are used.

## Runtime routes

The executable contract is [`backend/openapi.json`](../../backend/openapi.json). IDs are UUIDs. Collection limit defaults to 50 and accepts 1–100. Unknown query/body fields are rejected. Errors expose a safe code/message and server-generated request ID. API/auth responses are not cacheable.

| Route | Available behavior |
| --- | --- |
| `GET /healthz`, `GET /readyz` | Process health; database migration-table readiness |
| `GET /auth/login`, `GET /auth/callback` | Managed OIDC flow; 503 when provider is unconfigured |
| `POST /auth/dev-login` | Explicit loopback fixture sign-in only; absent otherwise |
| `GET /api/v1/session` | Identity, memberships, expiry and session CSRF token |
| `POST /api/v1/session/logout` | Revoke current session and clear cookie; anonymous returns 401 |
| `GET /api/v1/workspaces` | Signed cursor pagination over current memberships |
| `POST /api/v1/workspaces` | Transactional owner workspace creation; Idempotency-Key required |
| `GET /api/v1/workspaces/{workspaceId}` | Membership-scoped workspace + ETag |
| `PATCH /api/v1/workspaces/{workspaceId}` | Owner/admin rename + If-Match; missing 428, conflict 412 |
| `GET /api/v1/workspaces/{workspaceId}/servers` | Scoped server metadata, signed pagination |
| `GET /api/v1/workspaces/{workspaceId}/servers/{serverId}` | Scoped server metadata |
| `GET …/servers/{serverId}/snapshot` | Last stored observation; fresh/stale/unavailable, provenance and nullable metrics |
| `GET …/servers/{serverId}/players` | One stored player observation; availability/freshness distinguish empty from unavailable |
| `GET …/servers/{serverId}/console` | Signed pagination in stored arrival sequence; sequence is a decimal string to preserve PostgreSQL bigint precision |
| `GET …/servers/{serverId}/policies` | Current read restrictions, disabled write capabilities and ETag |
| `GET /api/v1/workspaces/{workspaceId}/entitlements` | Fixed private-beta configuration; no usage ledger or payments |
| `GET /api/v1/workspaces/{workspaceId}/mcp-instances` | Scoped draft metadata, signed pagination |
| `GET /api/v1/mcp-instances/{instanceId}` | Scoped instance metadata; endpoint alone does not provision a service |
| `GET /api/v1/mcp-instances/{instanceId}/client-config` | Scope checked, then 503 `MCP_NOT_READY` |
| `/mcp/{instanceId}` | 501 `MCP_NOT_IMPLEMENTED`; no tools executed, no working MCP OAuth advertised |

Other proposed routes are unavailable. `restart_server` and the rest of the canonical write registry are schema definitions only; all write capabilities are disabled. Sample read capability flags describe the local fixture cache, not verified PikaMC capabilities. Local MCP instances remain draft.

## Verification and limits

All 40 tests pass: 37 use a new native PostgreSQL 18 cluster on Windows x64, randomly authenticated on loopback; three validate Neon input/target guards without a database. Tests are independent of application `.env` and private `.env.setup`. Coverage includes tenant scope, composite foreign keys, authentication/revocation, CSRF/Origin, strict validation, idempotency concurrency/replay after revocation, transactional rollback, parameterized SQL, optimistic concurrency, scoped cursors, snapshot freshness/nulls, fixtures, disabled MCP/write paths, OIDC flow crypto/identity resolution, OpenAPI response validation, rate limits, HTTP serving and safe logs. Runtime creation uses a principal row lock; first login uses a unique identity constraint/savepoint, with eight concurrent requests leaving exactly one user and enclosing rollback tested. Neon setup tests cover empty public initialization beside an existing auth schema, replay without changing data, and refusal of wrong database targets/foreign objects. Migration/fixture CLI uses advisory locks on direct connections, not Hyperdrive. Windows cleanup uses `pg_ctl` to stop the owned temporary cluster; the authorized native test run passed all 40 tests. Managed provider login, Workers/Hyperdrive and live Minecraft transport have not been exercised.

The user confirmed the supplied Neon database is dedicated to Sune development. The setup CLI verified TLS certificates/hostname and required SCRAM-SHA-256-PLUS before querying, then applied the immutable foundation migration in a transaction to `public`. The live database has 16 Sune tables, one migration record with a matching checksum, and empty application tables; nine existing `neon_auth` tables were preserved. No cloud fixtures were seeded. This is a database schema milestone, not an API deployment or Neon Auth integration. See [Neon setup](NEON_DATABASE_SETUP.md).

The documented local demo was also started and called over HTTP: health returned `ok`, fixture sign-in resolved owner A, and the scoped server collection returned two fixtures. Runtime dependency audit reported zero known vulnerabilities on 2026-10-08; this is an advisory lookup, not a complete security audit.

The frontend and its uncommitted playlist are preserved. No public backend deployment, host connection or Cloudflare worker change is part of this release. Database records for servers/connections are currently created by local fixtures, not by a public provisioning API. No quota race can be claimed verified because provisioning is absent. No operations/approvals/jobs, connector, authorization server for AI clients, SSE, usage or billing exists yet.

Use a reviewed, separate database runtime role before public deployment. Database owners can still modify audit. Rate limiting is in-memory and IP-based, with `trustProxy=false`; public deployment needs trusted edge handling and shared limits. Login/provider and session housekeeping, database backups/restoration and provider/edge operational checks remain before production.

## Inputs needed for the next phase

The user has selected managed login, with Discord first and Google later, and confirmed that PikaMC is a monthly rented VPS running Minecraft and an existing MCP server. They currently use the panel and are unsure about SSH/root/sudo access. OS-level installation privileges and available CPU/RAM are therefore still unverified. The foundation does not require real credentials; co-locating an initial backend is a possibility to evaluate once those facts are known, not an authorized deployment.

1. **Managed identity service:** vendor, public OIDC issuer and client ID; enable Discord first and configure allowed callback/origin. Google can follow later. Discord application credentials belong in the chosen broker's connection settings, not directly in Sune's OIDC variables. Enter Sune's broker client secret through ignored local environment configuration or a secret store when the vendor is chosen.
2. **Upstream MCP compatibility:** Antigravity's guide reports cached `ping` and `minecraft_command` input schemas, but software/version, negotiated transport/protocol, structured outputs and Minecraft binding remain unknown. See [upstream review](PIKAMC_MCP_REVIEW.md); raw RCON command access is not a verified status/player/log contract.
3. **Secure reachability:** approved HTTPS or private route to upstream. Do not send bearer credentials over a public HTTP endpoint. Upstream credentials stay server-side and are never part of frontend DTOs or MCP client examples.
4. **Sune compute/domain:** Workers + PostgreSQL is selected. Neon development schema is initialized in the user's account. A restricted runtime role, Hyperdrive binding, Worker entrypoint, domains/routing and secure upstream reachability remain pending. Existing Neon Auth tables do not imply a selected/verified OIDC broker. A separate user-managed machine and Docker are not required. Confirm PikaMC privileges only if considering extra host processes for a connector/tunnel. Cloudflare Pages remains the frontend target.

Workers + managed PostgreSQL is the chosen deployment target, not an implemented Worker runtime. API identity/workspace flows no longer use advisory locks; migration/seed CLI must use direct connections outside Hyperdrive. Use caching-disabled binding for session/permission/revocation reads, and validate runtime/OIDC/crypto/database/MCP behavior separately. See [selected plan](WORKERS_POSTGRES_PLAN.md); the 40 tests verify Node/PostgreSQL and setup guards, not Workers.

For upstream discovery, the previously connected Agent can report its existing client metadata and redacted tool schemas. New `tools/list` requests require verified HTTPS/private reachability; do not use the reference's public HTTP bearer example or execute Minecraft tools just to inventory capabilities.

Next implementation follows the blueprint's read-only slice: bounded upstream discovery, explicit trusted schema mapping, stored real observations, verified server binding, instance provisioning and inbound MCP authorization/client conformance. Frontend live integration and write dispatch follow those checks. Public hosting, third-party account creation and billing are not silently activated by local tests.
