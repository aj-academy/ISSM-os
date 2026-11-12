# Streaming backup readiness (Phase 6B+)

Branch: `feature/dr-streaming-backup-readiness`

## What changed

- Disk-backed `pg_dump` via `createDiskBackedPgDump()` (`--file=`), denying Production hosts before client preflight.
- Versioned streaming AES-256-GCM file format `issm-bak-stream-v1` (`streaming-file-encryption.ts`).
- Stage helper `runStreamingDatabaseBackupStage()` (dump → encrypt → manifest → plaintext unlink).
- Local staging `uploadEncryptedArtifactFromFile()` for large artifacts without buffering whole ciphertext.
- On-disk decrypt + `restoreCustomDumpFileToLab()` for restore compatibility.
- Existing `issm-bak-v1` in-memory envelopes remain supported for small lab artifacts.

## PostgreSQL client major version

Do **not** assume Production is PostgreSQL 15.

Discover server major before installing clients:

1. Owner-approved read-only SQL: `SHOW server_version;` / `SHOW server_version_num;`
2. Or Supabase dashboard → Project Settings → Infrastructure / Database version
3. Install matching **client** major (`pg_dump`/`pg_restore`) on the worker host

Windows official install (owner approval required):

```text
winget install --id PostgreSQL.PostgreSQL.<MAJOR> -e
```

Example candidates: `PostgreSQL.PostgreSQL.15`, `PostgreSQL.PostgreSQL.16`, `PostgreSQL.PostgreSQL.17`.

Set:

- `ISSM_BACKUP_PG_DUMP_PATH`
- `ISSM_BACKUP_PG_RESTORE_PATH`

## Staging

Prefer `E:\ISSM-backup-staging` (more free space than `C:`).

## Docker restore lab

Docker Desktop may be installed but daemon stopped. Owner must start Docker before lab restore.

Recommended disposable lab:

```text
docker run --rm -e POSTGRES_PASSWORD=lab -p 55432:5432 postgres:<MAJOR>
```

Lab URL must not contain Production ref `ulfpefapjpglqrqbmgxp`.

## Production protections

Default deny-list still includes `ulfpefapjpglqrqbmgxp`. Streaming work does not bypass it.

## Disposable lab evidence (sanitized)

Opt-in harness: `tests/integration/streaming-docker-restore-lab.test.ts`  
Enable with `ISSM_STREAMING_DOCKER_LAB=1` against **localhost-only** disposable containers (`issm_backup_source` / `issm_restore_target`). Synthetic rows only.

Verified locally (no Production/QA access):

| Check | Result |
| --- | --- |
| Disk-backed dump → `issm-bak-stream-v1` encrypt → manifest SHA-256 | PASS |
| Decrypt + `pg_restore` into separate disposable target | PASS |
| Row count / schema / FK constraints / migration ledger | PASS |
| Wrong key / corrupt ciphertext rejection | PASS |
| Production host deny-list on dump + restore helpers | PASS |
| Heap stayed bounded during streaming stage | PASS |

Client major must match the lab/server major for restore. Newer host `pg_dump`/`pg_restore` against older targets can emit unsupported session GUCs (for example `transaction_timeout`).

## Worker integration status

Phase 6B `runWorkerBackupJob` supports an **opt-in** streaming database path:

- Enable via `deps.streamingDatabase` and/or `ISSM_BACKUP_STREAMING_DATABASE=1`
- Flow: `prepareStreamingDatabasePlaintext` → `encryptStreamingDatabasePlaintext` (`issm-bak-stream-v1`) → `uploadEncryptedArtifactFromFile`
- Legacy `issm-bak-v1` / chunked JSON envelopes remain the default for non-streaming jobs and for Storage object artifacts
- Restore verification decrypts both formats (`database.dump.enc` stream + `*.enc.json` envelopes)
- Production host deny-list, schedule OFF defaults, and Vercel refusal are unchanged

### Offsite file upload

| Provider | `uploadEncryptedArtifactFromFile` | Notes |
| --- | --- | --- |
| LOCAL_STAGING | Yes | Lab/isolated only — not an off-device backup |
| S3_COMPATIBLE | Yes | Disk-streamed single-PUT (≤64 MiB) with precomputed SHA-256; real multipart Create/Upload/Complete/Abort when `ISSM_BACKUP_S3_MULTIPART_ENABLED=1` for larger artifacts; Head + streamed Get verify |
| GOOGLE_DRIVE | No | Unattended adapter not activated |

Multipart remains **opt-in** (`ISSM_BACKUP_S3_MULTIPART_ENABLED`). When disabled, oversized artifacts fail closed.

### Remaining supervised Production blockers

1. Version-matched PostgreSQL clients on the worker host
2. Owner-approved S3-compatible credentials + IAM (Put/Head/Get; multipart APIs if `ISSM_BACKUP_S3_MULTIPART_ENABLED`)
3. Explicit Production access authorization (deny-list stays fail-closed; do not weaken)
4. Schedule remains OFF until separately authorized (`ISSM_BACKUP_SCHEDULE_ENABLED`)
5. Auth/Storage coverage remains PARTIAL / UNSUPPORTED
