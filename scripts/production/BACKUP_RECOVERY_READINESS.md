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
