# NIKHILESH — Exact QA SQL Editor execution (required now)

**Status:** Cursor cannot execute QA postgres SQL (no MCP, no Management API privileges, CLI unauthenticated, no DB URL).  
**Action required from NIKHILESH:** run the scripts below in the official Supabase SQL Editor.

## Dashboard location

1. Open https://supabase.com/dashboard/project/wfjfqrhrvfxhtehipnwv/sql/new  
2. Confirm project ref is **wfjfqrhrvfxhtehipnwv** (QA).  
3. Do **not** open Production `ulfpefapjpglqrqbmgxp`.  
4. Role: postgres / SQL Editor default is sufficient.

## Step 1 — Baseline (read-only)

Paste and run:

`docs/performance/evidence/final-closure/00_BASELINE_READONLY.sql`

Expected row highlights:

| Field | Expected |
|---|---|
| memberships_total | >= 3208 |
| faculty_assignments_total | 33 |
| faculty_assignments_active | 31 |
| enrolments_active | 3007 |
| target_benchmark_memberships | 0 |
| dual_faculty_assignment_rows | 0 |
| document_*_exists | false |
| atomic_rpc_exists | false |
| fn_checksum_by_proname **or** fn_checksum_by_signature | `01e690051d46f55038fb8cc69cddfd2f` **or** `ecd26638523185a179f68cc5e4b01497` |
| migration_ledger_checksum | `3e0b019748a62932aa39e04f1384f67f` |
| admissions migrations | `20261211115628`, `20261211134359`, `20261211140257` present |

Save the Notices / result grids.

## Step 2 — Corrected consolidated rollback validation (ONE script)

Paste and run the **entire** file:

`docs/performance/evidence/final-closure/CHATGPT_QA_CONSOLIDATED_ROLLBACK_VALIDATION.sql`

Contract:

- Part A0 pre-exec ledger verify (outside tx; no GUC handoff)
- Single `BEGIN` … `ROLLBACK`
- No `COMMIT`
- Temporary security function replace + temporary probes + 5 memberships + 2 faculty assignments + fixtures
- All rolled back
- Part E independently recomputes live baseline (no session GUC survival required)

**PASS signals required:**

1. Notice: `ALL_SECURITY_AND_ROLE_ASSERTIONS_PASSED (developer=NIKHILESH)`
2. Notice: `POST_ROLLBACK_OK independent_live_baseline_matches expected_checksums_and_counts (developer=NIKHILESH)`
3. Result row: `result = CONSOLIDATED_ROLLBACK_VALIDATION_PASS`

If it raises `ASSERT_FAIL...`, `BASELINE_FAIL...`, or `POST_ROLLBACK_FAIL...`, copy the exact exception text back to Cursor. Do not permanently install.

## Step 3 — Post-rollback baseline

Re-run Step 1. Counts/checksums must match Step 1 (no permanent residue).

## Step 4 — Document Compliance rollback-only (NEXT after Step 2 PASS)

`docs/performance/evidence/final-closure/DOCUMENT_COMPLIANCE_ROLLBACK_ONLY_VALIDATION.sql`

Expect:

1. Notice `DOCUMENT_COMPLIANCE_ASSERTIONS_OK`
2. `ROLLBACK`
3. Notice `DOCUMENT_COMPLIANCE_POST_ROLLBACK_OK clean`
4. Result row `result = DOCUMENT_COMPLIANCE_ROLLBACK_VALIDATION_PASS`

## Step 5 — Permanent QA installation (authorized 12 Dec 2026)

Paste and run the **entire** file in QA SQL Editor only:

`docs/performance/evidence/final-closure/ISSM_ACADEMICS_PERMANENT_QA_INSTALL.sql`

**PASS result row required:**

`result = PERMANENT_QA_INSTALLATION_PASS`

Guarded complete rollback (only if needed):

`docs/performance/evidence/final-closure/ISSM_ACADEMICS_PERMANENT_QA_ROLLBACK.sql`

Expected: `result = PERMANENT_QA_ROLLBACK_PASS`

Atomic Timetable RPC remains **out of scope**. No Production. No commit/push from Cursor.
