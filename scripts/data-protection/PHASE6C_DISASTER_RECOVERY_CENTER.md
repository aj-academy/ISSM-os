# Phase 6C — Disaster Recovery Center & automated restore verification

## Status

Review-only. **No production backup/restore. No production SQL apply. Schedule OFF. `ISSM_DR_CENTER_ENABLED` OFF.**

## Deliverables

| Item | Location |
|------|----------|
| DR Center UI extensions | `data-protection-dr-center-workspace.tsx` |
| Restore verification engine | `restore-verification.ts` |
| RPO/RTO targets & measurements | `rpo-rto.ts` |
| Backup alerts (dedupe/ack) | `backup-alerts.ts` |
| Supervised recovery workflow | `recovery-workflow.ts` |
| S3 size fail-closed + segmented design | `s3-segmented-upload.ts` (uses 64 MiB single-PUT ceiling) |
| Review-only migration | `20261023100000_data_protection_phase6c_dr_center_restore.sql` |

## Verification statuses (unchanged semantics)

1. **BACKUP_COMPLETED** — encrypted artifacts produced  
2. **OFFSITE_VERIFIED** — remote integrity passed  
3. **RESTORE_TESTED** — isolated restore drill passed (actual recovery, not checksum alone)

## Feature flags (default OFF)

| Env | Default |
|-----|---------|
| `ISSM_DR_CENTER_ENABLED` | OFF |
| `ISSM_BACKUP_WORKER_ENABLED` | OFF |
| `ISSM_BACKUP_SCHEDULE_ENABLED` | OFF |
| `ISSM_BACKUP_S3_MULTIPART_ENABLED` | OFF |

## RPO / RTO

Configurable via `ISSM_BACKUP_TARGET_RPO_HOURS` / `ISSM_BACKUP_TARGET_RTO_HOURS`.  
Lab measurements are **not** a production SLA.

## Alerts

Kinds: backup failed/overdue, heartbeat missing, storage incomplete, offsite verify failed, restore drill failed, encryption unavailable, artifact corruption, capacity.  
Delivery defaults to `SUPPRESSED_DEV` — no live production notifications in development.

## Supervised recovery

`REQUESTED → REVIEWED → APPROVED → PREPARED → VERIFIED → COMPLETED|FAILED`  
No automatic production restore. Production requires separate authorization id + `AUTHORIZE_PRODUCTION_RESTORE`. UI has no live restore button.

## S3 size safety

Single-PUT max **64 MiB**. Oversized artifacts fail closed unless owner enables segmented upload (`ISSM_BACKUP_S3_MULTIPART_ENABLED`). Never reports OK for truncated uploads.

## Security

- Canonical GSA for inventory RPCs  
- No key material in DB  
- Encrypted-only offsite artifacts  
- Temporary plaintext cleaned after restore drills  
- Denied production host fragments for restore destinations  

## Phase 6D next step

Owner-authorized lab restore against disposable Postgres service in CI, alert channel wiring after approval, and production cutover runbook — still no automatic production restore.
