# Production backup — Gate C, 2026-10-17

**Reader, encrypted capture and local rehearsal passed. Off-machine custody remains pending.** The user reports Drive and Bitwarden are prepared; this is not confirmation that the archive/key were stored or retrieved. No production migration, deployment, retention deletion, scheduler or Minecraft write was enabled.

## Actual evidence

| Item | Observed result |
| --- | --- |
| Tool source | 229aa5c, committed/pushed before live preparation |
| Validation | TypeScript build; preparation 10/10, identity/CLI 5/5, maintenance/backup 10/10, operator-role 6/6; synthetic owned clusters |
| Production SQL preflight | sune_production, PostgreSQL 18.6, 23 public tables, exact checksum-validated 001–004 |
| Production API | 730cbcdb-aaf7-411d-90ea-2216fafc8699 at 100%, observed again 2026-10-17 |
| Production Pages | a77d72fa-2d6c-4517-abb0-9d647bc956b8; service binding sune-api |
| Production binding inventory | Hyperdrive b949c2507b354c9d87b945927e6dc31a, database sune_production/runtime sune_runtime, verify-full, query cache disabled; OAuth KV 59d060563bc24ec1ab63fd9bc51f69b1 |
| Dedicated reader | sune_ops_production_reader, inherited NOLOGIN sune_backup_reader; actual separate-login identity/privilege checks passed |
| Capture | 2026-10-17T10:50:37.617Z; encrypted archive of 23 tables/4 migrations |
| Archive SHA-256 | 1aea38efd2bd142abb64b13209ca0be4093375ecd3bb889bac86c5dd7f5acb5b |
| Saved-file local rehearsal | 2026-10-17T10:50:57.393Z; 23 tables/53 rows; sourceContentVerified=true, quarantined=true; same archive SHA-256 |
| Custody | Awaiting manual Drive archive upload and Bitwarden full-key-JSON Secure Note, then retrieval and second rehearsal |

Preparation granted only reader schema/table/sequence access and LOGIN-specific CONNECT. It reused the existing NOLOGIN group without granting database CONNECT to that group or to staging LOGIN. Runtime permissions, application rows and migration history were not changed by this workflow. Admin credentials were used only for bounded role preparation; capture used the restricted reader with direct verified Neon TLS.

The actual rehearsal read the saved encrypted file, decrypted/authenticated it, restored to a fresh owned loopback PostgreSQL 18 database, verified all source contents, then quarantined restored credentials and stopped its owned cluster. It did not target the remote production database. This proves local restore, not remote disaster cutover.

The preflight also observed zero currently valid production connectors and zero active Agent grants. The former test connector is expired. Re-enrollment through the normal authorized host flow is needed before a later production connector canary; this backup step did not renew or replace it.

## What remains for Gate C

Follow [the exact handoff instructions](PRODUCTION_BACKUP_HANDOFF.md). After the user confirms retrieval, compare the downloaded archive SHA-256 to the capture and rehearse using the distinct key JSON taken from the saved Bitwarden note. The original working key must not stand in for that test.

Record the user-reported off-machine provenance separately from cryptographic/file verification. A matching hash plus successful GCM authentication/content verification proves the returned files form a valid recovery pair; it does not independently audit the user's cloud-account protection.

Backup roles/passwords, Minecraft worlds, RCON/connector settings and journals, OAuth KV values, Worker secrets/bindings and cloud-account recovery are outside this SQL archive. Binding IDs above are an inventory, not a backup of secret/KV values. Actual disaster cutover, ongoing backup scheduling, retention policy, RPO/RTO and remote recovery tests remain later gates.

Gate D still requires a concrete rollout review covering 005–008, runtime grants, compatible API/Pages artifacts, one authorized connector and the containment/compatibility plan before any production upgrade.
