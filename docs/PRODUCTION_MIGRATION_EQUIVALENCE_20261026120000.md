# Production migration equivalence — `20261026120000` (PR #261)

Production project: `ulfpefapjpglqrqbmgxp`  
Decision date: 2026-10-29  
Scope: Class Teacher twice-daily attendance migration only.

## Immutable alias

| Field | Value |
|---|---|
| Canonical repository file | `supabase/migrations/20261026120000_academic_attendance_class_teacher_twice_daily.sql` |
| Canonical version (filename) | `20261026120000` |
| Production ledger version | `20261029052832` |
| Production ledger name | `20261026120000_academic_attendance_class_teacher_twice_daily` |
| Statements shape | single `text[]` element |
| LF-normalized SHA-256 | `77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce` |
| Ledger count after apply | `180` |
| Canonical version row present | **No** (`version = 20261026120000` count = 0) |

Cause: Supabase Management API `POST /database/migrations` stamps `version` with the apply timestamp while preserving the submitted `name` (filename without `.sql`).

## Equivalence rule

Treat production row `version=20261029052832` / matching name / matching body hash as the **already-applied** equivalent of repository migration `20261026120000`.

Do **not**:

- Re-apply the SQL
- Rewrite or “repair” the ledger version to `20261026120000`
- Delete the `20261029052832` row
- Allowlist `20261026120000_academic_attendance_class_teacher_twice_daily.sql` for production again

## Guard

Fail-closed for production Node writers:

- `scripts/lib/refuse-production-blocked-migrations.mjs` blocks version `20261026120000`
- `scripts/lib/sql-writer-guard.mjs` enforces that block on production `apply-one`
- `scripts/apply-remote-migrations.mjs` also skips when a remote migration **name** already carries the canonical 14-digit prefix (covers Management API timestamp versions)

Historical blocks `20261030170000` / `20261030180000` remain unchanged (see `docs/PRODUCTION_MIGRATION_EQUIVALENCE_20261030.md`).

## Path coverage

| Path | Protected? | Notes |
|---|---|---|
| `apply-remote-migrations.mjs apply-one` | Yes | Blocked version + name-prefix already-applied skip |
| `apply-migration-file.mjs` | Yes | Writer guard refuses blocked production version |
| Bulk `apply` mode | Yes | Refused for production; name-prefix skip if ever used non-prod |
| `supabase db push` / CLI | **No automatic enforcement** | CLI keys on `schema_migrations.version`. Filename version `20261026120000` is absent, so CLI would treat it as pending. **Never run `supabase db push` against production.** Alias documentation alone is not sufficient for CLI. |

## Related: expected `20261031120000` behavior

The same Management API path will assign a **new generated** `version` timestamp for `20261031120000_academic_attendance_class_teacher_select_scope.sql` while recording the full filename as `name`. Before/after apply, verify by name + unwrapped statements hash + schema effects — not by assuming `version = 20261031120000`. After a successful 3112 apply, add a matching equivalence/block entry before any retry.
