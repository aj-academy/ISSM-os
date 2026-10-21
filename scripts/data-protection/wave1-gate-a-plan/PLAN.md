# Wave 1 Gate A — Session Pooler Execution Plan (NOT EXECUTED)

**Status:** REBOUND to the latest SELECT snapshot — do not execute until migration freeze is owner-confirmed and Session Pooler read-only auth passes.  
**Project:** `ulfpefapjpglqrqbmgxp`  
**Version:** `20261016190000`  
**Name:** `20261016190000_data_protection_document_recovery`  
**LF SHA256:** `81ec5377ebe4550c63b98a3031c6d1b0c53708cca672ab48f662c94bebb28c14` (matches approved digest)  

## Binding snapshot (must still match at execution)

| Field | Value |
|---|---|
| applied_count | 158 |
| history_fp | `c93619501bf0c2cb5b0545e611043ae951a0a2d10119f0dc75988ce96a631608` |
| snapshot_at | 2026-10-21T16:52:31.630Z |

The count and fingerprint above are the last observed snapshot, not a permanent binding. Preflight and the locked transaction both recheck them. Any drift raises `fingerprint_drift` or `history_count_mismatch` and the transaction rolls back before COMMIT. Do not apply.

## Forbidden

- Do **not** run stale `issm-run-dp.ps1` / `issm-build-dp.mjs` (targets `20261015133000`, count 121)
- Do **not** `supabase db push` / migration repair
- Do **not** apply any other pending migration in this wave
- Do **not** enable `ISSM_DOCUMENT_RECOVERY_ENABLED`
- Do **not** apply Gate B / Phase 5 / Phase 6 SQL
- Do **not** GRANT EXECUTE on mutating Gate A RPCs to `authenticated`/`anon`

## Required freeze

**Status: PENDING OWNER.** This plan does not confirm the freeze.

A migration-only freeze is required during Gate A deployment. It covers:

1. DEV and test provisioning scripts (`identities:provision`, `identities:reset`, must-campus QA, admissions UAT provision/repair)
2. Demo seeders (placement, academics, admissions UAT)
3. Remote migration apply scripts (`scripts/apply-migration-file.mjs`, `scripts/apply-remote-migrations.mjs`)
4. Manual migration writers (Supabase dashboard SQL and Management API `POST /database/migrations`)

Normal ISSM application operations, login, and application-driven account management stay operational. This freeze does not suspend, edit, or delete any user account.

Re-run preflight immediately before apply. Abort on fingerprint or count drift.

## Procedure (future authorized run only)

1. Interactive Session Pooler password (WinForms; not saved)
2. Host `aws-0-ap-northeast-1.pooler.supabase.com:5432`, user `postgres.ulfpefapjpglqrqbmgxp`
3. Run `issm-preflight-gate-a.sql` — require `fp_match=true` and `count_match=true`
4. Run `issm-apply-20261016190000.sql` in a single transaction (artifact embeds BEGIN/COMMIT)
5. On any exception → transaction rolls back before COMMIT
6. Run `issm-verify-20261016190000.sql`
7. Confirm feature flags remain absent

## Release authorization checklist

| Item | Status |
|---|---|
| Migration-only freeze | PENDING OWNER |
| Production feature flags | OWNER-CONFIRMED ABSENT |
| Gate A execution | NOT AUTHORIZED |
| Account changes | NONE |
| Last observed history | 158 / `c93619501bf0c2cb5b0545e611043ae951a0a2d10119f0dc75988ce96a631608` — recheck inside the locked transaction; abort on drift |

## Artifacts in this folder

- `source-file-copy.sql` — exact origin/main bytes used
- `source-sha256.txt`
- `snapshot-binding.json`
- `issm-preflight-gate-a.sql`
- `issm-apply-20261016190000.sql`
- `issm-verify-20261016190000.sql`
- `PLAN.md` (this file)

## Safeguards preserved from Phase 1 runner

- SHARE ROW EXCLUSIVE lock on `schema_migrations`
- History fingerprint guard inside transaction
- Count recheck inside transaction
- Statement SHA recorded in history row
- Other-rows-unchanged check
- Post-apply object + privilege checks
- `ON_ERROR_STOP` + rollback-before-commit semantics
