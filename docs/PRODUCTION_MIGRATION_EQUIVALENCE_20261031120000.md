# Production migration equivalence — `20261031120000` (PR #261)

Production project: `ulfpefapjpglqrqbmgxp`  
Decision date: 2026-10-29  
Scope: Class Teacher SELECT scope migration only.

## Immutable alias

| Field | Value |
|---|---|
| Canonical repository file | `supabase/migrations/20261031120000_academic_attendance_class_teacher_select_scope.sql` |
| Canonical version (filename) | `20261031120000` |
| Production ledger version | `20261029054456` |
| Production ledger name | `20261031120000_academic_attendance_class_teacher_select_scope` |
| Statements shape | single `text[]` element |
| LF-normalized SHA-256 | `f1969c749cb3a7f99ada26b9df889072cbf9e37c543939275bdb950707ceeb60` |
| Ledger count after apply | `181` |
| Canonical version row present | **No** (`version = 20261031120000` count = 0) |

Cause: Supabase Management API `POST /database/migrations` stamps `version` with the apply timestamp while preserving the submitted `name` (filename without `.sql`).

## Equivalence rule

Treat production row `version=20261029054456` / matching name / matching body hash as the **already-applied** equivalent of repository migration `20261031120000`.

Do **not**:

- Re-apply the SQL
- Rewrite or “repair” the ledger version to `20261031120000`
- Delete the `20261029054456` row
- Allowlist `20261031120000_academic_attendance_class_teacher_select_scope.sql` for production again

## Companion alias

`20261026120000` remains aliased to ledger `20261029052832` — see `docs/PRODUCTION_MIGRATION_EQUIVALENCE_20261026120000.md`.

## Guard

- `scripts/lib/refuse-production-blocked-migrations.mjs` blocks version `20261031120000`
- `scripts/apply-remote-migrations.mjs` skips when a remote migration **name** already carries the canonical 14-digit prefix
- Never run `supabase db push` against production
