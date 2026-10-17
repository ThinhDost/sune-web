# Operations foundation — 2026-10-12

Source update 2026-10-15: [capacity](CAPACITY_LIMITS.md) adds 008 and [an isolated scheduler](SCHEDULED_OPERATIONS.md) reuses these operations with a bundled manifest. Current source has 30 tables/eight migrations; scheduler is disabled/observe and unprovisioned. The original 007 milestone/evidence follow.

Source only; migration `007_maintenance_indexes.sql`. Production remains migrations 001–004. Rotation 005, approved operations 006 and maintenance indexes 007 have not been rolled out. No scheduled job, paid service, production backup or retention deletion is activated by this change.

## Components and boundaries

- `scripts/application-backup.ts`: a bounded logical snapshot of **all Sune public tables** for a recognized migration prefix. Current source has 28 tables/seven migrations; the deployed four-migration schema has 23 tables. This replaces the scope limitation of the old foundation-only helper for future releases; the old helper/history is retained.
- `scripts/operations-cli.ts`: deliberate operator commands for key creation, capture, restore rehearsal, status, dry-run/apply retention and role grants. Nothing runs during API startup. There is no web/MCP maintenance or restore endpoint.
- `scripts/maintenance.ts`: bounded transient-data cleanup, operation expiry/receipt reconciliation and aggregate health. Existing operation reconciliation is reused, so expired execution permits still become unknown and are never dispatched again.
- `scripts/operations-privileges.ts`: separate backup-reader and maintenance role grants. API runtime grants are unchanged. Provisioning requires an administrator; routine tasks use restricted operator accounts.
- Migration 007 adds expiry/deadline/log indexes without changing prior migrations or introducing a hosted service.

```mermaid
flowchart LR
  Operator[Trusted operator on private machine] --> CLI[Node operator CLI]
  CLI -->|Direct verified TLS| DB[(Neon Sune database)]
  DB -->|Repeatable-read rows + schema/sequence metadata| Snapshot[Bounded snapshot in memory]
  Key[Separate private 32-byte key] --> AEAD[AES-256-GCM]
  Snapshot --> AEAD
  AEAD --> Archive[Encrypted private archive]
  Archive --> Check[Authenticate and validate]
  Check --> Local[(New owned loopback PostgreSQL)]
  Local --> Verify[Compare schema fingerprint and every row]
  Verify --> Quarantine[Revoke restored credentials; prevent job replay]
  Quarantine --> Proof[Counts and verification proof; stop owned cluster]
  CLI -->|Explicit dry-run or apply| Retention[Bounded cleanup/reconcile transaction]
  CLI --> Status[Aggregate status JSON]
```

Snapshot captures rows under `REPEATABLE READ READ ONLY`, UTC, per-query/lock deadlines, and access-share locks against conflicting table DDL. Table data remains JSON text until PostgreSQL restores it; JavaScript does not round-trip bigint/timestamps through ordinary numbers. Cursors fetch 128 rows at a time, with 100,000 rows/table and approximately 32 MiB of source row text; the final encrypted format caps plaintext at 64 MiB. Limit failures abort instead of truncating data. Sorting/fingerprinting/query costs still make this a private-beta logical backup tool, not a streaming backup service for arbitrary large databases.

The encrypted metadata includes source database name and capture timestamp; capture/rehearsal proof reports them so an operator can identify the intended archive. They never select a restore connection. The migration prefix/checksums, relation inventory and schema fingerprint guard accidental schema drift. Unknown public relations/routines/types, additional application schemas, user triggers, enabled row-level security, unexpected sequences and altered migration history are refused. Capture sets `row_security=off` to fail rather than silently accept policy-filtered rows; this setting does not grant permission to bypass RLS. The fingerprint is checked against DDL recreated from repository migrations before data is inserted. A captured archive remains **unverified until rehearsal succeeds**. Same PostgreSQL major version is required; a production source with a different major needs a matching rehearsal runtime rather than bypassing the guard.

Only the known identity sequence is captured. Sequences do not share the row transaction's rollback/snapshot behavior, so gaps are acceptable; restored sequence state must not be behind the maximum restored console sequence. This tool does not capture database roles/passwords, Cloudflare OAuth KV, Worker bindings/secrets, private connector settings/RCON passwords or Minecraft worlds. A database save is not a world backup. These resources need their own recovery procedures. Additional Neon Auth schemas are refused, not silently omitted.

## Encryption, files and recovery safety

Archives use Node `crypto` AES-256-GCM with a fresh 12-byte nonce, 16-byte authentication tag and authenticated format marker. Wrong keys, modified bytes and invalid/oversized formats fail before restore. The random 32-byte key is not a user password and is never printed. Archive SHA-256 is an integrity identifier, not a substitute for GCM authentication.

CLI creates unique directories under ignored `backend/.local/`: `backup-keys/`, `backups/` and `restore-rehearsals/`. On Windows, new directories remove inherited ACLs and grant only the current account, SYSTEM and Administrators; files inherit those permissions. On POSIX, new directories/files use 0700/0600. CLI resolves paths and refuses symlinks/paths outside its private root. Do not copy private files to frontend assets. The environment file also contains credentials and needs a restricted OS ACL.

Keeping key and archive in different directories on the same disk does **not** protect against whole-machine compromise/loss. Store an encrypted copy off the machine and a separately protected recovery copy of its key. No upload/remote storage/key escrow is configured here; losing the only key makes the archive unusable. Backups retained locally also contain sensitive historical data even when live retention deletes it; backup expiry/secure storage remains an operator policy to establish.

Restore command creates its own fresh loopback cluster and a database named `sune_restore_*`, never an arbitrary production target. The library additionally checks actual database name/address/version, an empty target, known tables/order/checksums, schema fingerprint, all row contents and sequence state. Data/DDL validation failures roll back. After exact content verification, **before commit**, it quarantines the restored database:

1. Revoke sessions, clear OAuth web flows, revoke Agent grants and connectors/enrollment codes, remove rotation retry receipts, revoke connections/change bindings and suspend non-revoked instances.
2. Turn pending/approved/executing operations into `unknown / RECOVERY_QUARANTINE` and disable their outbox jobs. Minecraft may have acted after the backup timestamp, so even a proposal still pending in the snapshot cannot now prove it never ran. Existing final results remain historical evidence.
3. Append recovery operation events. No credential is re-enabled and no write is replayed. Old Agent/machine credentials are denied by the restored database's current state.

The rehearsal compares pre-quarantine contents, then proves safe final state; it is deliberately not a byte-identical active clone. Original database and host are untouched. A real disaster cutover needs a separate approved runbook: stop/contain original dispatch, restore to isolated infrastructure, quarantine, install new runtime credentials/bindings, then fresh user sign-in/Agent consent and connector enrollment. Verify Minecraft state/world backups before new operations. This CLI does not automatically cut over production or promise recovery of changes after capture.

## Operator commands

Run from `backend/`. Build first with `npm run build`; `npm run ops -- help` prints usage.

1. `npm run ops -- key-init` creates a private key and prints only its relative file path.
2. Copy `.env.operations.example` to `.env.operations` **only if that file does not already exist**. Privately fill `SUNE_OPS_DATABASE_URL` and `SUNE_BACKUP_KEY_FILE`. Use a direct Neon endpoint with verified TLS; pooler URLs/TLS downgrades are refused. Never send either field's contents to chat. The explicit `--database` must match the URL and actual server database.
3. `npm run ops -- backup --database sune_production` captures an encrypted archive and prints path/hash/counts with `restoreVerified:false`. This is an operator example, not an action performed in this task.
4. `npm run ops -- rehearse --file <archive-path>` rereads the saved archive, authenticates it, verifies/quarantines a new local database and writes a private verification JSON. It stops only its owned cluster. Do not call a backup verified from a successful capture alone.
5. `npm run ops -- status --database sune_production` emits aggregate JSON. `npm run ops -- maintenance --database sune_production` is dry-run; adding `--apply --batch 200` deletes/reconciles bounded eligible data. No automatic schedule is installed.

An optional `SUNE_OPERATIONS_ENV_FILE` chooses another environment file **within `.local`**, useful for separate backup/maintenance operator accounts and disposable tests. Restore rehearsal ignores the remote database URL and always creates its owned local target. Help/key-init do not need database credentials.

Before routine use, an administrator explicitly provisions `sune_backup_reader` and `sune_maintenance` as non-superuser, non-owner roles without CREATE/BYPASSRLS or inherited higher roles. They may be NOLOGIN group roles assigned to separate restricted LOGIN accounts; the URL then uses the LOGIN account, not the NOLOGIN group name. `npm run ops -- roles --database NAME` grants the supported permissions using an admin input, not a runtime connection. Unsafe/missing/inherited/broad roles fail closed. The command does not create accounts/passwords or change runtime permissions. Keep admin input separate from routine input afterward.

Backup-reader SELECT access can read sensitive application rows. Maintenance has SELECT access plus DELETE on only retention tables, state/result updates for operations/outbox, a workspace lock column and INSERT on operation events. It cannot approve by editing approval fields, create jobs, change payload/grant scopes, migrate or delete human/operation audit. It is still a trusted global operator role: SQL DELETE privileges are not themselves restricted to expired rows; the CLI supplies/rechecks eligibility. Do not hand these accounts to an Agent/browser/customer, or describe them as tenant-scoped credentials.

## Retention and monitoring

Default grace windows, relative to PostgreSQL time:

| Data | Eligible for bounded cleanup |
| --- | --- |
| Sessions | Expired or revoked more than 7 days ago |
| Web OAuth flows | Expired more than 1 day ago |
| Idempotency records | Expired more than 7 days ago; live/recent retry window retained |
| OAuth exchange replay guards | Expired more than 7 days ago, after their original TTL |
| Connector enrollments | Expired more than 7 days ago |
| Rotation retry receipt | Valid-until more than 1 day ago |
| Console entries | Older than 30 days |
| Agent grants | Expired more than 30 days ago, and not referenced by an operation |

Human audit, credential events, operations and operation events are **not deleted**. No users/workspaces/servers/instances or current observations are deleted. Long-lived history/backups still need capacity and retention policy; this is not a privacy erasure or full archival system.

`--batch` is 1–1000, default 200; cap applies per cleanup table and to total operation reconciliations. Apply uses one transaction and a nonblocking advisory lock against another maintenance run. Reconciliation takes workspace then operation locks, matching approval/dispatch; busy workspaces are skipped. Deletes recheck cutoff eligibility after concurrent changes, preserving a newly refreshed receipt. Failure rolls back the run; retries may do another bounded batch. An over-limit/backlogged dataset needs repeated runs.

Status reports active/stale/expired connectors, blocked bindings, delayed approvals, overdue executing jobs, total unknown operations and recent unknowns (24 hours). Staleness checks both receipt and observation timestamps, connection state and future skew. Historical unknown totals are informational; current problem counts produce `degraded`. It emits no tenant/user/client IDs, URLs, payloads, tokens, passwords or raw RCON output. Existing HTTP `/healthz` is liveness and `/readyz` is a minimal DB check; neither is a restore test or guarantee of host availability. There is no external alert delivery, continuously running collector, usage billing ledger or global SaaS concurrency control in this milestone.

## Verification and release gate

Verification: 102/102 Node/PostgreSQL tests passed, including 10 new operator cases; 13 compiled workerd cases passed, with the separately verified real-Minecraft case skipped because this change adds no host command behavior. A final focused run passed all 10 operator cases after hardening path/write-profile guards. Cases exercise authenticated encryption, all-table restore, precision, recovery quarantine and source isolation, legacy four-migration restore, actual schema drift/nonempty-target refusal, SQL privilege boundaries, bounded cleanup/replay-window retention, concurrent locks, aggregate redaction, actual saved-file CLI rehearsal and concurrent repeatable-read capture. Only synthetic data and owned PostgreSQL clusters are used; no production retention/capture/restore/deploy is claimed.

Before rollout: take and rehearse a real current production snapshot with a matching PostgreSQL major; arrange separate encrypted off-machine storage/key custody; apply 005–008 and runtime/operator grants deliberately; deploy compatible Worker/Pages/connector; verify actual Antigravity write consent/approval, rotation and revoke with the user. Then test two independent hosts, load/global limits and a real disaster-recovery cutover. No paid tier or billing is requested.

References: [Node crypto authenticated encryption](https://nodejs.org/docs/latest-v24.x/api/crypto.html#class-decipheriv), [PostgreSQL repeatable-read isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [sequence semantics](https://www.postgresql.org/docs/18/functions-sequence.html).

## Production reader preparation — 2026-10-17

The production capture path now requires the dedicated LOGIN sune_ops_production_reader, inherited NOLOGIN profile sune_backup_reader and the verified 004 or 008 prefix. It rejects owner/runtime connections before key loading or capture, including an owner session using SET ROLE. Effective table reads, schema usage, sequence SELECT without USAGE/UPDATE, ownership, memberships and environment CONNECT isolation are checked.

After building, deliberately run:
~~~powershell
node dist/scripts/prepare-production-backup.js --environment production --prepare
~~~

This bounded preparation uses the private setup administrator only to create/reuse the owned reader and grant reads. It does not migrate, grant maintenance writes, schedule work or deploy. Existing production/staging PUBLIC CONNECT must already be revoked; unsafe ACLs are refused rather than silently repaired. The shared group never receives database CONNECT. A durable private credential is written before CREATE; an interrupted preparation can resume with its saved password without rotation. Unknown existing credentials fail closed.

The credential stays in .local/releases/production-backup-reader.env, with only OPERATOR_PASSWORD and SUNE_OPS_DATABASE_URL. Use a separate private operations environment file adding SUNE_BACKUP_KEY_FILE for capture/rehearsal; never place the setup administrator URL in that file. Original general role-grant examples above describe the broader operations foundation, not the reader-only production preparation.

Build and focused synthetic PostgreSQL/CLI tests must pass before live preparation. Capture remains unverified until the saved archive has been restored. Off-machine custody additionally requires a retrieved archive and separately retrieved key, not the working originals.
