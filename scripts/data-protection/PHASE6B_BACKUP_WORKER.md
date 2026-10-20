# Phase 6B — Real backup worker & offsite integration

## Status

Review-only operational engine on top of Phase 6A. **No production backup execution. No production SQL apply. No production Storage reads. Production schedule: OFF.**

## Deliverables

| Item | Location |
|------|----------|
| Pipeline phases | `src/lib/disaster-recovery/backup-pipeline.ts` |
| Chunked AES-GCM | `src/lib/disaster-recovery/chunked-encryption.ts` |
| Real `pg_dump` adapter | `src/server/services/disaster-recovery/adapters/pg-dump-worker.ts` |
| Storage object-byte adapter | `src/server/services/disaster-recovery/adapters/storage-object-worker.ts` |
| S3 SigV4 + provider | `providers/s3-sigv4.ts`, `providers/s3-compatible.ts` |
| Worker orchestrator | `worker/orchestrator.ts` |
| Scheduler foundation | `worker/scheduler.ts` |
| CLI guard | `scripts/disaster-recovery/backup-worker.mjs` |
| Metadata migration | `supabase/migrations/20261022100000_data_protection_phase6b_backup_worker_metadata.sql` |
| DR Center UI | Super Admin → Data Protection → Disaster Recovery |

## Verification statuses (not equivalent)

1. **BACKUP_COMPLETED** — encrypted artifacts produced (not yet remotely verified)
2. **OFFSITE_VERIFIED** — remote integrity check passed
3. **RESTORE_TESTED** — isolated restore drill passed (separate gate; never auto-set)

Job `status=COMPLETED` requires offsite verification in the worker. Restore readiness stays `UNKNOWN` until an explicit restore drill.

## Key management

| Env | Purpose |
|-----|---------|
| `ISSM_BACKUP_ENCRYPTION_KEY` | 32-byte base64 AES-256 (approved secret store only) |
| Key version | `sha256(key)[0:16]` on job metadata — never the key |
| Local `backup.key` | **Never** auto-loaded |

Losing the key permanently prevents recovery of ciphertext.

## Worker flags (all default OFF)

| Env | Default | Meaning |
|-----|---------|---------|
| `ISSM_BACKUP_WORKER_ENABLED` | OFF | Dedicated worker may run |
| `ISSM_BACKUP_SCHEDULE_ENABLED` | OFF | Scheduling authorized |
| `ISSM_DR_CENTER_ENABLED` | OFF | Super Admin DR UI inventory |

CLI additionally requires `--confirm RUN_BACKUP` and refuses Vercel.

## Database worker

Required on the dedicated host:

- `ISSM_BACKUP_PG_DUMP_PATH` — absolute path to `pg_dump`
- `ISSM_BACKUP_DATABASE_URL` — disposable / authorized URL only
- Production host fragment `ulfpefapjpglqrqbmgxp` is denied by default

Coverage exclusions (never claim complete Supabase platform backup):

- Edge Functions, dashboard secrets, platform config
- PITR / WAL continuous recovery
- Auth admin APIs beyond role-permitted SQL

## Storage-byte backup

- `ISSM_BACKUP_STORAGE_ENABLED=true`
- `ISSM_BACKUP_STORAGE_URL` + `ISSM_BACKUP_STORAGE_SERVICE_KEY` (service role / dedicated key)
- Downloads object bytes (never public URLs as substitutes)
- Reports missing / changed objects during the backup window
- Not a guaranteed point-in-time snapshot across long windows

## Offsite providers

| Provider | Status |
|----------|--------|
| `NOT_CONFIGURED` | Default |
| `LOCAL_STAGING` | Lab / CI only |
| `S3_COMPATIBLE` | Implemented (Put/Head/Get SigV4) when credentials set |
| `GOOGLE_DRIVE` | Documented; unattended API not activated |

S3 env: `ISSM_BACKUP_S3_ENDPOINT`, `ISSM_BACKUP_S3_BUCKET`, `ISSM_BACKUP_S3_ACCESS_KEY_ID`, `ISSM_BACKUP_S3_SECRET_ACCESS_KEY`, `ISSM_BACKUP_S3_REGION`, `ISSM_BACKUP_OFFSITE_PROVIDER=S3_COMPATIBLE`.

Prefer a dedicated private bucket with versioning / object-lock where available. No public ACL. No delete permissions on the worker IAM role. Worker never deletes existing backups.

### Google Drive (unattended)

Requires service account + Shared Drive / domain-wide delegation. Manual owner Drive access does **not** grant worker API access. Prefer S3-compatible until Drive is owner-approved.

## Suggested schedules (not activated)

See `SUGGESTED_BACKUP_SCHEDULES` in `worker/scheduler.ts` (daily DB, daily/suitable Storage, weekly integrity, restore-readiness).

## Security & cost considerations

- Ciphertext only offsite; no plaintext on shared disks
- No secrets in logs, DB metadata, or client bundles
- Worker must not run in Vercel request lifecycle
- Estimated monthly infra (when activated): S3/R2 storage + egress for dump size × retention + small compute for worker — typically low tens of USD for small institutions; scale with Storage object volume

## Production activation checklist (owner only)

1. Apply Phase 6A + 6B migrations after review (not via bulk `db push` without plan)
2. Provision encryption key in approved secret store
3. Provision disposable restore lab Postgres + `pg_dump` matching major version
4. Provision private S3-compatible bucket + least-privilege IAM
5. Set worker host env; keep schedule OFF until dry-run succeeds
6. Run lab backup → decrypt → restore into isolated DB
7. Authorize Storage-byte lab against non-production buckets
8. Only then consider `ISSM_BACKUP_SCHEDULE_ENABLED=true`
9. Gate A/B, governance SQL, physical purge remain separate approvals

## Phase 6C next step

Isolated restore drills, restore-readiness automation, optional Drive unattended adapter (if approved), and production cutover runbook with measured RPO/RTO — still no automatic production purge.
