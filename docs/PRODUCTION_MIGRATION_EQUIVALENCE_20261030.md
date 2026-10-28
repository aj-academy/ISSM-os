# Production migration historical equivalence (2026-10-30)

Production project: `ulfpefapjpglqrqbmgxp`  
Ledger at release decision: **177** versions, latest `20261030160000`  
Main tip at merge of PR #276 / #278: `dfb4419` (later commits may exist on `main`)

These repository migration files must **not** be executed against production. Do **not** insert ledger rows for them. Do **not** mark them applied.

## Guard

Fail-closed enforcement lives in:

- `scripts/lib/refuse-production-blocked-migrations.mjs`
- `scripts/lib/sql-writer-guard.mjs` (production `apply-one` path)

GitHub Actions do **not** apply SQL migrations. Manual writers (`scripts/apply-migration-file.mjs`, `scripts/apply-remote-migrations.mjs`) refuse production execution of the blocked versions even if they are mistakenly allowlisted. DEV/QA `apply-one` remains allowed.

## Equivalence table

| Repo version | Filename | Production status | Prior production evidence |
|---|---|---|---|
| `20261030170000` | `placement_opportunity_list_read_only.sql` | **Do not execute** | Intended read-only behavior already present: `placement_current_student_identity_id()` is STABLE and lookup-only (no `resolve_placement_journey_identity` write path); `placement_own_journey_identity_state()` and `ensure_own_placement_journey_identity()` exist with authenticated EXECUTE. No production ledger row for `20261030170000`. |
| `20261030180000` | `admissions_intake_service_role_grants.sql` | **Do not execute** | Same grant intent already recorded as **`20261030130000`** / `admissions_intake_service_role_grants`. Live privileges: `service_role` EXECUTE on `admissions_intake_resolve_and_create_lead(...)`; SELECT/UPDATE on `admission_leads`; SELECT on `admission_lead_sources`. |

## Operator rules

1. Never run `supabase db push` against production while these files remain pending relative to the production ledger.
2. Never add either filename to `scripts/production-migration-allowlist.txt`.
3. Never `migration repair` / insert `20261030170000` or `20261030180000` into production `schema_migrations`.
4. DEV/QA may apply these files when that environment still lacks the intended objects.
