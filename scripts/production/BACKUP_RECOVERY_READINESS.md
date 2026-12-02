# Backup & recovery readiness — admissions Production gate

## What is ready in-repo

- Streaming / disk-backed dump + encrypt path documented in `scripts/data-protection/STREAMING_BACKUP_READINESS.md`.
- Phase 6A infrastructure notes in `scripts/data-protection/PHASE6A_BACKUP_INFRASTRUCTURE.md`.
- Backup worker entrypoint: `scripts/disaster-recovery/backup-worker.mjs`.
- Production host refusal helpers under `scripts/lib/refuse-production-*`.

## What is not yet evidenced against Production

| Check | Required | Current |
|-------|----------|---------|
| `SHOW server_version` on Production | Owner-approved readonly URL | **Missing** `ISSM_PRODUCTION_READONLY_DATABASE_URL` |
| Matching `pg_dump`/`pg_restore` client major | Installed on backup worker | Pending version discovery |
| Fresh snapshot / PITR before reset | Snapshot id | Pending operator |
| Lab restore drill of latest artifact | Restore log | Pending operator |

## Gate rule

Do **not** treat green CI or disposable-PG import benches as Production backup verification.  
Admissions reset execute mode stays blocked until inventory + backup evidence + explicit user approval.

## Fresh preparation — 01/12/26

- Read-only Production preflight captured at `2026-12-01 15:28:56 UTC`.
- Production PostgreSQL is `17.6`; current database size is `94,178,451` bytes.
- The #391 `archived_at` schema is live and migration ledger version `20261201145611`
  records `20261201150000_admissions_lead_import_history`; it must not be reapplied.
- Active non-archived `IMPORTING` batches at preflight: `0`.
- Matching `pg_dump`/`pg_restore` client `17.6` is installed locally.
- Disposable reset rehearsal passed on PostgreSQL `17.6`; evidence is recorded in
  `scripts/qa/scale-harness/admissions-reset-rehearsal-results.json`.
- This prepares the backup gate but does not substitute for a fresh operator-created
  Production snapshot/PITR reference and restore evidence before any reset authorization.
