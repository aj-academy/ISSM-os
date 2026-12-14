# Academics release migration inventory (2026-12-12)

Production-safe SQL extracted from validated permanent QA install sources. **No Production execution** is authorized by this document.

## Supabase migrations (auto path)

| File | Version | Purpose |
|------|---------|---------|
| `supabase/migrations/20261212160000_academics_p0_security_functions.sql` | `20261212160000` | Replaces eight P0 `SECURITY DEFINER` helpers with fail-closed predicates, scope parity, and preserved EXECUTE ACLs. Includes pre-flight signature guard DO block. |
| `supabase/migrations/20261212161000_academics_student_own_enrolment_scope_guard.sql` | `20261212161000` | Non-recursive Student own-enrolment SELECT via `student_can_select_own_enrolment`; split restrictive INSERT/UPDATE/DELETE guards. Includes forward assert DO block. |
| `supabase/migrations/20261212162000_academics_document_compliance_ensure.sql` | `20261212162000` | Idempotent **post-20261023** delta: aborts if compliance tables/helpers missing (directs operators to apply `20261023*` first); re-applies validated Document Compliance storage path helpers + `academic_documents_storage_can_access`; re-applies `academic_document_submissions` operational `scope_guard`; restores compliance helper `EXECUTE` grants + `notify pgrst`. Does **not** recreate full Document Compliance DDL/tables/RPCs. |

### Prerequisites (Production)

1. Normal migration history through `20261212150000` (or current branch tip).
2. Document Compliance base (if not already applied):  
   `20261023090000_academic_student_document_compliance.sql`,  
   `20261023091500_academic_compliance_match_row_security.sql`,  
   `20261023093000_academic_compliance_helper_execute_grants.sql`.  
   Migration `20261212162000` is safe to run only after those objects exist.
3. `20261116220000_operational_scope_guard.sql` (and related M8 isolation migrations) should already be in ledger for environments that created `academic_document_submissions` before scope columns; `20261212162000` idempotently re-applies the submissions guard pattern validated in permanent QA install.

## QA vs Production separation

| Concern | QA SQL Editor / permanent install | Production migrations |
|---------|-----------------------------------|------------------------|
| P0 security functions | Part 1 of `ISSM_ACADEMICS_PERMANENT_QA_INSTALL.sql` | `20261212160000` |
| Student RLS correction | Part 2 | `20261212161000` |
| **Five TEST scope memberships** | Part 3 (`QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql`) | **Excluded** — use `docs/performance/evidence/final-closure/QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql` on QA only |
| **Dual-faculty teaching assignments** | Part 3 | **Excluded** — same QA-only forward SQL |
| Full Document Compliance DDL | Part 5 (`DOCUMENT_COMPLIANCE_FORWARD.sql` bulk) | Historical `20261023*` migrations; **not** duplicated in `20261212162000` |
| Submissions `scope_guard` reapply + grants | End of Part 5 / forward file | `20261212162000` |
| Atomic Timetable RPC | Explicitly out of scope | **Not included** |
| QA count / checksum assertions | Permanent install pre/post blocks | **Not included** |

## Manual rollback SQL (`docs/performance/evidence/final-closure/release/`)

| File | Reverses |
|------|----------|
| `ACADEMICS_RELEASE_SECURITY_FUNCTIONS_ROLLBACK.sql` | Prior canonical definitions for all eight security functions (from `ACADEMICS_P0_SECURITY_FUNCTIONS_ROLLBACK.sql`). |
| `ACADEMICS_RELEASE_STUDENT_OWN_ENROLMENT_ROLLBACK.sql` | Legacy single `FOR ALL` `student_academic_enrolments_scope_guard`; drops correction helper. |
| `ACADEMICS_RELEASE_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK.sql` | Drops `academic_document_submissions_scope_guard` only. Full compliance teardown remains `DOCUMENT_COMPLIANCE_ROLLBACK.sql` (destructive). |

## Ledger reconciliation (review-gated)

`QA_LEDGER_RECONCILIATION_REVIEW_GATED.sql` — read-only diagnostics when QA applied DDL without `schema_migrations` rows. **No INSERT into `schema_migrations`.** Registration requires separate explicit authorization.

## Source lineage

- `docs/performance/evidence/final-closure/ISSM_ACADEMICS_PERMANENT_QA_INSTALL.sql` (Parts 1–2, 5 tail only for 62000)
- `docs/performance/evidence/final-closure/ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql`
- `docs/performance/evidence/final-closure/STUDENT_OWN_ENROLMENT_SCOPE_GUARD_FORWARD.sql`
- `docs/performance/evidence/final-closure/DOCUMENT_COMPLIANCE_FORWARD.sql` (lines ~1145–1182 for scope guard reapply; storage replacement intentionally **not** re-shipped in 62000 when `20261023*` already applied)