# Backend implementation status

Updated 2026-10-10. The implementation is in [`backend/`](../../backend/README.md). Cloudflare Workers + PostgreSQL production is implemented; see [deployment instructions](PRODUCTION_DEPLOYMENT.md). Node/Fastify remains the local runtime; Workers executes the same route definitions through a Fetch adapter. Architecture/blueprint documents include features still unimplemented.

## Lifecycle extension — implemented locally, not deployed

The follow-up [Agent OAuth/MCP gateway](AGENT_OAUTH_MCP.md) is implemented locally with migration `003_agent_authorization.sql`, SDK stateless transport, explicit browser consent/PKCE, resource-bound grants, PostgreSQL replay gates and admin grant list/revoke APIs. Verification passes **67 Node/PostgreSQL and 11 workerd/PostgreSQL tests**, including the restricted runtime role, official SDK client and legacy transport. No real Minecraft or Antigravity CLI call has been verified yet. The user selected Antigravity CLI 1.3.2 and a separate Windows Minecraft test server. `MCP_ENABLED=false` remains the production default; there is no cloud KV binding or new deployment in this change.

On 2026-10-10 the [connection/server/instance APIs](CONNECTION_LIFECYCLE.md) were implemented with migration `002_connection_lifecycle.sql`: admin-only draft creation, scoped listing, bounded checks/cancellation, binding changes/revocation, reverified registration/rename, and draft/suspend/revoke instance writes. Transactions recheck membership, serialize workspace quota, enforce revisions/idempotency and write resource-specific audit. Instances preserve their original binding version. Network verification has an injected trusted interface; the production default fails honestly with `HOST_ADAPTER_NOT_CONFIGURED`. No live host adapter, enrollment or fabricated observation was added.

Verification now passes **67 Node/PostgreSQL tests and 7 workerd/PostgreSQL tests**. New cases cover migration from the immutable foundation, cross-tenant credentials, cancellation/revocation/role-loss races, registration binding/expiry/reverification, quota concurrency, terminal revocation and the restricted runtime SQL grants. A workerd regression uncovered serializer schema mutation; the build now compiles cloned schemas. Tests do not read cloud credentials or call Minecraft/Neon. Windows sandbox blocks native initdb WAL renames; tests were run outside that sandbox with dedicated temporary loopback clusters.

Cloud databases and the published Worker still have the previously deployed foundation; these extensions were **not migrated or deployed**. With the new Worker feature gate enabled and KV bound, MCP uses bearer OAuth and activation/profile routes are available for verified ready instances. With the gate disabled, Worker MCP returns 503 and ordinary Node MCP remains 501. Frontend Minecraft data remains illustrative. Billing/payments/subscriptions are deferred at the user's request; the one-instance private-beta limit is technical capacity, not a payment feature.

## Implemented foundation

The service runs on Node.js 24 with TypeScript/Fastify and PostgreSQL. Migrations create users/provider identities, sessions, encrypted OIDC login flows, workspaces/memberships, composite tenant-bound connection/server records, cached observations, policies, console entries, draft MCP instances, fixed entitlement configuration, workspace idempotency records and audit events.

There is no client-supplied actor or role. API authentication resolves a stored session; every resource read checks current workspace membership. Rename requires owner/admin. Server policies independently restrict status/player/log reads. Scope failures return 404; missing/expired/revoked sessions return 401. Mutation hooks enforce session CSRF tokens and exact Origin. Workspace creation, membership, entitlement, idempotency and audit commit together; concurrent duplicate requests create one workspace. Rename compares a revision atomically. Reads do not create synthetic observations.

The selected direct Discord OAuth2 Authorization Code flow uses `openid-client`, browser-bound single-use state, a confidential client secret and fixed HTTPS token/profile endpoints. Scope is only `identify`; the trusted profile's stable string ID maps to `(https://discord.com, subject)`. Provider tokens are discarded; identity/session creation and previous-session revocation share one transaction. Requests forbid redirects, bound JSON to 16 KiB and use eight-second timeouts. No stored user passwords, Discord tokens or implicit email account linking are used. The user completed real local Discord consent and confirmed session JSON, alongside mocked-provider integration tests. Managed OIDC code/PKCE/state/nonce remains an unconfigured alternative; both providers cannot be enabled together. Direct Discord is not advertised as OIDC/PKCE.

## Runtime routes

The executable contract is [`backend/openapi.json`](../../backend/openapi.json). IDs are UUIDs. Collection limit defaults to 50 and accepts 1–100. Unknown query/body fields are rejected. Errors expose a safe code/message and server-generated request ID. API/auth responses are not cacheable.

| Route | Available behavior |
| --- | --- |
| `GET /healthz`, `GET /readyz` | Process health; database migration-table readiness |
| `GET /auth/providers` | Configured provider IDs/login path only; empty list before configuration |
| `GET /auth/login`, `GET /auth/callback` | Direct Discord or optional managed OIDC; 503 when provider is unconfigured; successful callback sets session and redirects with 303 |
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

The route table above describes the production foundation. The lifecycle extension has additional routes listed in [CONNECTION_LIFECYCLE.md](CONNECTION_LIFECYCLE.md). `restart_server` and the rest of the canonical write registry are schema definitions only; all write capabilities are disabled. Read capabilities now come from the stored verified connection capabilities; explicit local fixtures seed their own read capabilities. Local MCP instances remain draft unless suspended/revoked.

## Verification and limits

All 53 tests pass, independent of application `.env`, `.env.setup` and `.env.discord`. Foundation and Discord suites use dedicated native PostgreSQL 18 clusters on loopback with random credentials; three standalone tests validate Neon input/target guards. Coverage includes tenant scope, foreign keys, CSRF/Origin, validation, idempotency/concurrency, rollback, parameterized SQL, revisions/cursors, freshness, fixtures, disabled MCP paths, OIDC crypto/identity resolution, OpenAPI, rate limits, HTTP serving and safe logs. Thirteen Discord tests cover successful login/session/logout, cookie/state mismatch, expiry/replay, concurrent callbacks, wrong provider/client/issuer/callback, cancellation, malformed/oversized/error responses, stable identity, rotation rollback and auth limits. Runtime creation uses a principal row lock; first login uses the identity unique constraint/savepoint. Neon tests preserve existing auth data and refuse wrong database/foreign objects. Migration/fixture CLI uses direct advisory locks outside Hyperdrive. Windows `pg_ctl` stops the owned clusters. Managed OIDC login, Workers/Hyperdrive and live Minecraft transport have not been exercised.

The private `dev:discord` runner was started over HTTP; health returned `ok`, `/auth/providers` advertised Discord, and the user completed Discord login/consent and reported `data.user` at `/api/v1/session`. This is real provider verification on a fresh local database, not a public deployment or cloud account write. The runner does not load Neon credentials, fixtures or dev-login.

The user confirmed the supplied Neon database is dedicated to Sune development. The setup CLI verified TLS certificates/hostname and required SCRAM-SHA-256-PLUS before querying, then applied the immutable foundation migration in a transaction to `public`. The live database has 16 Sune tables, one migration record with a matching checksum, and empty application tables; nine existing `neon_auth` tables were preserved. No cloud fixtures were seeded. This is a database schema milestone, not an API deployment or Neon Auth integration. See [Neon setup](NEON_DATABASE_SETUP.md).

The documented local demo was also started and called over HTTP: health returned `ok`, fixture sign-in resolved owner A, and the scoped server collection returned two fixtures. Runtime dependency audit reported zero known vulnerabilities on 2026-10-08; this is an advisory lookup, not a complete security audit.

The uncommitted playlist is preserved. Production uses the private sune-api Worker through a Pages service binding; Discord sign-in is connected to the frontend. No Minecraft host connection is deployed. Lifecycle and Agent authorization are implemented locally; successful host verification is demonstrated with explicit test doubles, not real host network access. No operations/approvals/jobs, connector, usage or billing exists yet. Gateway SSE forwarding is tested; general subscriptions are not enabled.

Production uses a separate restricted runtime role; database owners can still modify audit. Cloudflare supplies trusted gateway routing and native per-location rate-limit bindings. Session housekeeping, backup restoration drills and sanitized operational monitoring remain follow-ups.

## Inputs needed for the next phase

The user explicitly selected direct Discord login, with Google later. On 2026-10-10 they clarified that they do not own the account renting the PikaMC VPS: another party supplied a connection guide and SFTP credentials for an Agent to access/manage Minecraft. Earlier descriptions of the user personally renting/managing the VPS are superseded. SFTP file access is confirmed; infrastructure administration, SSH shell/root/sudo, software installation and network configuration rights are not established. Changes to the existing host require coordination with the account owner or MCP operator. PikaMC is an optional existing-MCP integration test target, not a dependency of Sune's hosting or a prerequisite for building its backend. Discord credentials and the loopback callback were supplied through a private local file; no broker is required for this chosen flow.

1. **Public Discord integration:** deployed with canonical HTTPS origin/callback, persistent secrets, private Pages routing and six passing workerd integration tests. Frontend account views use the real API. The user confirmed production consent, their Discord name, logout and sign-in again. Google needs a later adapter and explicit account-linking strategy. Existing Neon Auth is not used by direct Discord.
2. **Upstream MCP compatibility:** Antigravity's guide reports cached `ping` and `minecraft_command` input schemas, but software/version, negotiated transport/protocol, structured outputs and Minecraft binding remain unknown. See [upstream review](PIKAMC_MCP_REVIEW.md); raw RCON command access is not a verified status/player/log contract.
3. **Secure reachability:** approved HTTPS or private route to upstream. On 2026-10-10 the documented endpoint resolved to public IPv4 and returned HTTP 401 without credentials; TLS on the same documented port failed with `ERR_SSL_WRONG_VERSION_NUMBER`. This verifies basic network reachability from the development machine, not MCP compatibility, credential validity, Minecraft binding or Worker reachability. No Authorization header or Minecraft tool call was sent. See [upstream review](PIKAMC_MCP_REVIEW.md). Do not send bearer credentials over a public HTTP endpoint. Upstream credentials stay server-side and are never part of frontend DTOs or MCP client examples.
4. **Sune compute/domain:** Workers + PostgreSQL is selected. Neon development schema is initialized in the user's account. The restricted production role, cache-disabled verified-TLS Hyperdrive, Worker entrypoint and canonical Pages routing are implemented. Secure upstream Minecraft reachability remains pending. Existing Neon Auth tables do not imply a selected/verified OIDC broker. A separate user-managed machine and Docker are not required. Host connector/tunnel installation on PikaMC must be arranged by an authorized infrastructure operator; do not infer that authority from the user's SFTP access. Cloudflare Pages remains the frontend target. Independent MCP gateway/authorization and connector development can proceed with isolated fixtures; proving the real Minecraft flow requires a controlled Minecraft test environment or another verified integration target.

Workers + managed PostgreSQL is deployed for the implemented API/auth slice. API identity/workspace flows no longer use advisory locks; migration/seed CLI must use direct connections outside Hyperdrive. Use caching-disabled binding for session/permission/revocation reads, and validate runtime/OAuth/crypto/database/MCP behavior separately. See [selected plan](WORKERS_POSTGRES_PLAN.md); 53 tests verify Node/PostgreSQL/Discord mocks/setup guards; six additional integration tests run the bundled production Worker in workerd.

For upstream discovery, the previously connected Agent can report its existing client metadata and redacted tool schemas. New `tools/list` requests require verified HTTPS/private reachability; do not use the reference's public HTTP bearer example or execute Minecraft tools just to inventory capabilities.

Next implementation follows the [MCP delivery plan](MCP_DELIVERY_PLAN.md): lifecycle APIs are built; inbound MCP authorization/gateway and a Sune connector with controlled Minecraft verification follow, then frontend integration. The user selected Antigravity/Gemini as the first client; exact product/version compatibility still needs real testing. PikaMC remains an optional adapter requiring verified secure reachability/binding. Controlled writes and operations follow the verified read-only MVP. Billing is out of current scope. This plan does not provision Minecraft or silently authorize deployment.
