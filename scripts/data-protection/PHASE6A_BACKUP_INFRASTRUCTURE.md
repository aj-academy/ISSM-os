# Phase 6A — Automated backup infrastructure

## Status

Review-only foundation. **No production backup execution. No production SQL apply. Schedule default OFF.**

## What Phase 6A delivers

1. Coverage model distinguishing FULL / PARTIAL / UNSUPPORTED (explicitly: pg_dump ≠ full Supabase platform backup).
2. Encrypted backup engine (AES-256-GCM) with key version ids, unique nonces, SHA256 manifests.
3. Database + Storage object-byte adapter contracts (inactive against live systems until Phase 6B worker).
4. Offsite provider interfaces: NOT_CONFIGURED (default), LOCAL_STAGING (lab/tests), S3_COMPATIBLE / GOOGLE_DRIVE (fail closed until activated).
5. GitHub Actions scaffold (`disaster-recovery-backup.yml`) — `workflow_dispatch` only, refuses without confirmation + schedule secret.
6. Review-only migration for job/artifact inventory metadata (no keys, no ciphertext).
7. Feature-gated Disaster Recovery Center (`ISSM_DR_CENTER_ENABLED`, default OFF).

## Reused components

| Component | Reuse |
|-----------|--------|
| AES-GCM envelope pattern | `secret-encryption.ts` pattern → `backup-encryption.ts` |
| GSA route guard / Data Protection UI chrome | existing super-admin shells |
| Feature-flag gate pattern | Phase 4/5 gates |
| FORCE RLS + revoke service_role | Phase 5 retention tables |
| GitHub Actions worker pattern | `admissions-workers.yml` (schedule intentionally omitted here) |

## Key management

| Env | Purpose |
|-----|---------|
| `ISSM_BACKUP_ENCRYPTION_KEY` | 32-byte base64 AES-256 key (server-only) |
| Key version | `sha256(key)[0:16]` stored on jobs — never the key |
| Custody | Separate from offsite artifact destination |

**Warning:** Losing the encryption key permanently prevents recovery of ciphertext. Do not reuse prior local `backup.key` files automatically. Do not upload plaintext keys to the same offsite destination as artifacts.

## External services required (future activation)

1. Dedicated backup worker host (or authorized Actions runner) with `pg_dump`
2. Authorized non-production (or owner-approved) database URL
3. Offsite destination credentials (Drive service account **or** S3-compatible)
4. Repository secrets for schedule enablement (still default OFF)

## Phase 6B next step

Activate dedicated worker execution: real `pg_dump`, live Storage pagination/download, authorized offsite upload verification, optional schedule after owner approval — still no Vercel long-dump path without runtime validation.
