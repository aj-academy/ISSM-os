# Production admissions reset — dependency manifest

**Target:** `ulfpefapjpglqrqbmgxp` / `https://one.issm.in`  
**Status:** Prepared only. No Production inventory, migration, reset, or deploy may run without explicit final user approval.

## Hard dependencies (must complete before execute)

| # | Dependency | Evidence required | Status |
|---|------------|-------------------|--------|
| 1 | Read-only inventory via `admissions-reset-inventory-readonly.sql` | Result rows + inventoried_at_utc | **BLOCKED** — `ISSM_PRODUCTION_READONLY_DATABASE_URL` not present in this agent environment |
| 2 | Verified backup / PITR snapshot covering admissions + auth linkage | Snapshot id, taken_at, restore drill note | **BLOCKED** — same readonly/backup credentials unavailable here |
| 3 | Confirm zero Academics-linked handovers that must be retained OR explicit exception list | `admission_student_handovers` linked count | Pending inventory |
| 4 | Pause inbound lead integrations + import workers | Operator checklist sign-off | Pending |
| 5 | Dry-run `admissions-operational-reset.sql` with GUCs set, execute=false | `deleted_estimate` JSON | Pending after 1–4 |
| 6 | Explicit user approval to set `app.admissions_reset_execute=true` | Chat/ticket approval | **STOP GATE** |

## In-scope operational tables (reset script)

Import rows/batches, duplicate submissions, source attributions, assignment/CRM events, calls, followups, CRM tasks, assessments, interviews, offers, confirmations, handovers, applications, applicants, leads (active + archived soft-delete paths as scripted).

## Out of scope (must not truncate)

`auth.users`, staff memberships, institutions, programmes, templates, integration credentials, academics, placements.

## Related migrations on this PR (apply only after approval)

- `20261201120000_admissions_unassigned_visibility_admin_only.sql`
- `20261201121000_admissions_bulk_lead_import_setbased.sql`
- `20261201122000_admissions_bulk_lead_import_p0_hardening.sql`
- Preserve `#381` allowlist entry `20261201043000_*` when merging main after `#381`.

## Backup / recovery readiness (lab evidence)

See `scripts/data-protection/STREAMING_BACKUP_READINESS.md` and `PHASE6A_BACKUP_INFRASTRUCTURE.md`.  
Disposable PG P0 gate proves import RPC correctness locally; it is **not** a Production backup substitute.
