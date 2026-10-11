# Approved Minecraft operations — 2026-10-12

Source milestone 5, migration `006_approved_operations.sql`. **Not deployed.** Production still runs the read-only release and migrations 001–004; rotation 005 and operations 006 need a separate rollout request. No billing or paid resources are added.

## Boundaries and architecture

Only two typed tools are executable: `send_message` to everyone using a `say` text argument, and `save_world` using the fixed `save-all flush` command. The message target is always broadcast; Minecraft interprets the text according to its `say` semantics. No raw console, shell, client-selected target expressions, moderation, start/restart/stop, files, backups or automation dispatch. An accepted broadcast command does not prove that a player received it. World save does not create an independent backup.

Three independent gates:

1. The host operator explicitly sets `allowApprovedWrites: true` in private connector settings (default absent/false). A connected report advertises only the two supported write tools. An old connector remains read-only.
2. The Sune admin sets `messages`/`commands` to `approval` on the selected server (default `block`). The policy API rejects `allow` and cannot enable unimplemented tools. Only these two groups are editable in this milestone.
3. The Agent requests and the human consents to `mcp:read mcp:write`. Existing grants migrate with `mcp:read` only. A read token invoking an available write tool receives HTTP 403 `insufficient_scope` with a scope challenge and resource metadata URL; compatible clients can request additional consent. Successful reauthorization replaces that client's prior grant without upgrading old tokens. Antigravity's actual write scope step-up remains to be verified by the user after a future rollout.

OAuth write consent allows **proposals**, not automatic execution. Every proposal still waits for a session-authenticated admin decision on Sune. MCP and connector bearer tokens cannot call the admin decision route. The same person who authorized the Agent may approve through their web session; this is not a two-person approval scheme. Client names/IDs are self-registered and do not prove a trusted application identity.

```mermaid
sequenceDiagram
  participant A as AI Agent
  participant U as Human admin in Sune
  participant W as Cloudflare Worker
  participant D as PostgreSQL
  participant C as Host connector
  participant F as Private local settings
  participant M as Minecraft private RCON
  A->>W: MCP typed tool + requestId, write OAuth token
  W->>D: Check grant, role, scope, policy, binding, recent host report
  W->>D: Insert immutable proposal + event
  W-->>A: operationId, pending, exact payload
  U->>W: Review; decision + payloadHash + If-Match + CSRF
  W->>D: Transaction: approval + durable outbox row + human audit
  C->>W: HTTPS outbound poll, own machine credential
  W->>D: Reconcile expiry; check current authorization
  W-->>C: Typed job bound to connector/deployment/server/policy
  C->>F: fsync intent and executionId BEFORE requesting start
  C->>W: Request start for this executionId/hash
  W->>D: Locked authorization checks; commit one execution intent
  W-->>C: Single executable permit with 30-second deadline
  C->>F: Persist executing BEFORE RCON write
  C->>M: Fixed allowlisted command + list read sentinel
  M-->>C: Known acknowledgement or ambiguous failure
  C->>F: Persist typed receipt before reporting it
  C->>W: Report receipt; retries resend receipt only
  W->>D: Store result and append event
  A->>W: get_operation(operationId)
  W-->>A: succeeded / failed / unknown
```

PostgreSQL is both the source of authority and durable dispatch intent. Approval and outbox insertion share one transaction: a lost response cannot leave a successful approval without a job, or a job without approval. Workers handles bounded HTTP requests; the host's existing Node process polls every ten seconds. This avoids adding Redis, a separate queue consumer or another VPS for a private beta. The tradeoffs are polling latency, database work/locks and a need for retention and larger-scale queue scheduling later. No Worker holds an open RCON connection to customer hosts.

## API and state contracts

- MCP `save_world({requestId: UUID})`; `send_message({requestId: UUID, message: string, target: {kind: "broadcast"}})`. Reuse requestId for an exact retry; a different payload conflicts. No MCP approval tool exists.
- MCP `get_operation({operationId: UUID})` exposes only the current Agent grant's proposals on its instance/server. It uses the status read policy and stays discoverable when a host disables new writes, so historical outcomes are still queryable.
- Session `PATCH /api/v1/workspaces/:workspaceId/servers/:serverId/policies`, body `{messages: "approval" | "block", commands: "approval" | "block"}`; requires current owner/admin, exact Origin, CSRF, Idempotency-Key and policy If-Match.
- Session `GET .../servers/:serverId/operations`: newest 50 operations, reconciled expiry/timeouts, admin-only. `GET .../operations/:operationId` also returns ETag. The existing permissions page displays exact arguments, selected server, client ID, policy/binding revisions, expiration, result and approval/rejection controls; Logs displays the same operation history.
- Session `POST .../operations/:operationId/decision`, body `{decision: "approve" | "reject", payloadHash: SHA256}`; same mutation safeguards, operation If-Match. The hash must match the reviewed immutable job, including operation/connector/connection/deployment/server, binding, policy revision, tool and canonical arguments.
- Machine `POST /api/v1/connectors/:connectorId/jobs/poll`, body `{deploymentId}`; returns a typed job or null. Repeat polls offer the same approved job until start; no executing/final job is offered again.
- Machine `POST .../jobs/:operationId/start`, body `{deploymentId, executionId, payloadHash}`; returns `{execute, state, deadline}`. Only the first committed start returns `execute: true`; even an exact retry returns false. Another executionId conflicts. Machine Origin, when present, must exactly match Sune.
- Machine `POST .../jobs/:operationId/result`, body `{deploymentId, executionId, outcome: {state, code}}`. Exact receipt retries succeed without another event; a contradictory final receipt conflicts. No raw RCON response is uploaded.

Proposal states: `pending → approved → executing → succeeded | failed | unknown`; rejection ends at `rejected`. Unstarted stale proposals become `expired`; invalidated approved jobs become `canceled`. Proposal/approval TTL is ten minutes from creation, not ten new minutes on approval. Current policy revision, grant revision/scope/expiry, requester and approver admin roles, instance state, entitlement state, server/deployment/binding, current connector credential and recent connected write capability report are checked again before start. Changing any policy invalidates old proposals/approvals, even if its new values are the same. Requests must be proposed again and reviewed again.

SQL technical guardrails: at most 32 unexpired pending/approved or executing operations per workspace, 12 new proposals per minute per grant. Expired pending/approved rows stop consuming proposal capacity even before a read/poll reconciles their stored state. Executing rows keep consuming capacity until a receipt/read/poll resolves them. These are database checks under the workspace lock, not a pricing plan or full global SaaS quota. History is capped to 50 per response; retention/global monitoring remain a later milestone.

## Crash and revocation semantics

There is **no exactly-once guarantee across PostgreSQL and Minecraft**. RCON has no atomic transaction or deduplication key shared with Sune. The design prevents issuing a second executable permit and recovering a process by blindly repeating an ambiguous command. It prefers uncertainty or a missed execution over duplicate side effects.

- Connector saves `pendingOperation` in its own atomic settings file: immutable job, random executionId, `intent`/`executing`/`receipt`, typed outcome. There is one pending job at a time. Durable PostgreSQL events hold longer-term history; local settings is a bounded recovery journal, not an archival audit log.
- If start never committed, retry can receive the first permit. If its response was lost after commit, retry says execute=false; recovery records `CONNECTOR_RECOVERY_UNKNOWN` and sends no command.
- If the process dies after saving `executing`, a restart records unknown and sends no command, including when the original process died before the actual socket write.
- If a receipt was saved, restart retries only receipt delivery. A lost receipt response never causes another RCON call. Existing credential renewal and explicit dead-PID lock recovery apply first.
- A missing receipt after 30 seconds becomes `unknown / RECEIPT_TIMEOUT` when polled/read/reconciled. A later already-saved known receipt may refine this timeout result. An ambiguous final host receipt cannot be overwritten with an invented success. There is no background cron that guarantees reconciliation at the exact deadline while nobody is polling.
- RCON reader authenticates to private literal IPs only. Writer bounds packet/response sizes and timeout. It waits for the first command response before sending a fixed `list` read sentinel; coalescing two requests in one TCP write failed on the real vanilla server. Sentinel output must parse as a player list. Save recognizes exact English acknowledgement variants, including concatenated feedback; unsupported/translated replies remain unknown. Vanilla `say` returns an empty RCON completion packet, which with the sentinel confirms processing, not player delivery. Auth/connection failure before a command is sent is failed; disconnect after sending is unknown. No automatic RCON retry, including `save-all flush`.
- Authorization is serialized at the start permit. A revocation committed before that point prevents dispatch. A revocation/policy edit **after** the permit can race with the already-started execution; it cannot undo a command or data already delivered. The connector additionally checks its configured identity, hash, tool/arguments, local write opt-in, abort state and short permit deadline. This is not continuous real-time revocation inside Minecraft.
- Credential theft/host compromise can forge a host report or receipt. TLS and least privilege protect transport/access; they do not prove Minecraft execution cryptographically. The host operator and connector are trusted within that host's limited scope. Protect settings/ACLs; revoke a compromised connection and repair the host. Do not copy a settings/journal onto another host.

Runtime SQL permits mutations only to state/result/approval columns. Payloads, tenant/binding/grant/requester identities and scopes cannot be edited by the runtime role. `operation_events` is INSERT/SELECT only; human approval also records the existing append-only human audit. Events omit credentials and raw reply text. The code uses parameters, strict schemas, escaped UI text and control-character checks; no shell is constructed from user input.

## Verification and rollout

Verified locally on 2026-10-12:

- Node/PostgreSQL: 92 passed, including concurrent proposals/decisions, three permission gates, tenant isolation, revoked/stale authority, immutable SQL evidence, capacity recovery after proposal expiry and connector SIGKILL recovery without a second RCON write. A native PostgreSQL startup connection reset during a parallel final run was followed by a clean sequential full run: 92 passed, zero failures.
- Compiled workerd: 13 passed; the separately enabled real-Minecraft case is skipped in the ordinary run. These tests include browser OAuth consent, actual token scopes, approved dispatch/receipts and read-only regressions.
- Real Minecraft Java 1.21.11: the release case passed with both broadcast and world save through authenticated MCP, the connector API and the generated standalone connector. The helper stopped its owned loopback Java process afterward; no PikaMC credentials or production database were used.
- Native Chrome approval UI: 1 passed with a synthetic API, checking escaped payloads, explicit confirmation, exact reviewed hash/revision, stale-decision rejection, policy changes, Logs navigation and no horizontal overflow at 390×844 and 1365×900. This does not verify a production session or physical mobile devices.
- Worker dry run and Pages packaging verify the candidate without publishing it. Pages contains 137 files and no private settings, environment or database files. Standalone connector: 26,301 bytes, SHA-256 `e8fcc4a41f3d0722f10aa62ef34a66da6270f897d26715364781b3d2f1452563`.

Normal `npm test` uses disposable PostgreSQL and software RCON providers; `npm run worker:test` exercises the compiled bundle and native browser consent. `npm run frontend:operations:test` uses Chrome and can load an existing Playwright installation through `SUNE_PLAYWRIGHT_MODULE`. `SUNE_CONNECTOR_RELEASE_TEST=true` with `npm run minecraft:test` executes the generated standalone artifact against the existing owned loopback Minecraft test server and stops its owned Java process. It never connects to PikaMC or changes its server.

Before a future production release: back up and rehearse restore for the current multi-migration schema; apply 005/006 and updated runtime grants; deploy Worker before the new Pages/connector artifact; keep host writes false and policies blocked until explicitly opted in; then have the user verify write scope consent and individual approval using their actual Antigravity client on an owned test host. Do not announce write access for all customer hosts from a successful local test. Git push does not publish this release.
