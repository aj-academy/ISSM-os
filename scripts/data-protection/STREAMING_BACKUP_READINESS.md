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
