# ISSM Academics — Final Release Preparation Report

Developer: NIKHILESH  
Prepared: 2026-12-12  
QA project: `wfjfqrhrvfxhtehipnwv`  
Production: `ulfpefapjpglqrqbmgxp` (not modified)

## Status

**READY_FOR_COMMIT_PUSH_AND_PR_APPROVAL** — subject to integrating current `origin/main` before push (branch is behind; no migration filename collisions).

## 1. Branch and HEAD

- Branch: `fix/nikhilesh-academics-workflow-stabilization`
- HEAD: `d1c8f3e07f59f871d8c60932c55e9aa329c687a3`
- Tracking: `origin/fix/nikhilesh-academics-workflow-stabilization`

## 2. origin/main SHA

- `d64aba31f1c1c2da2bd50e5f13328bd5705ecf83`
- Branch is **behind** main by Admissions queue/InitPlan + multi-device auth commits (PR #421/#423 lineage). No unique commits ahead until local release files are committed.

## 3. Release migration filenames

1. `supabase/migrations/20261212160000_academics_p0_security_functions.sql`
2. `supabase/migrations/20261212161000_academics_student_own_enrolment_scope_guard.sql`
3. `supabase/migrations/20261212162000_academics_document_compliance_ensure.sql`

Prerequisite already on main (checked out locally for ordering):

- `supabase/migrations/20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql`

Historical Document Compliance base (already in repo; do not duplicate):

- `20261023090000_academic_student_document_compliance.sql`
- `20261023091500_academic_compliance_match_row_security.sql`
- `20261023093000_academic_compliance_helper_execute_grants.sql`

## 4. QA-to-Production separation

| Item | Production migrations | QA-only |
|------|----------------------|---------|
| 8 security functions | `20261212160000` | Applied on QA via permanent install |
| Student own-enrolment RLS | `20261212161000` | Applied on QA via permanent install |
| Document Compliance ensure (storage + scope_guard) | `20261212162000` | Applied on QA via permanent install |
| 5 TEST memberships + 2 faculty assignments | **Excluded** | `QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql` |
| ~3000 benchmark Students | **Excluded** | QA fixtures only |
| Atomic Timetable RPC | **Excluded** | Absent on QA; not packaged |
| QA count/checksum assertions | **Excluded** | Permanent install harness only |

## 5. Forward / rollback parity

- Install source SHA-256: `7f0d827365eb3cf1db2259c93afaa11e933af45c7ac43b7f983b954b40ec4f9b` (matches authorization)
- Rollback source SHA-256: `6d485a77374196c65f8991e65b72913dbef3f10e0c0cb5ff6605430371569ffc` (matches authorization)
- All 8 security function bodies: migration ≡ validated FORWARD
- `student_can_select_own_enrolment`: migration ≡ validated FORWARD
- `academic_documents_storage_can_access`: ensure migration **preserves** isolation-era `20261119110000` body (Production MD5 `5abb0f0f…`); must **not** equal simplified `DOCUMENT_COMPLIANCE_FORWARD` / `20261023` accessor
- Manual rollbacks: `docs/performance/evidence/final-closure/release/ACADEMICS_RELEASE_*_ROLLBACK.sql`
- QA ledger diagnostics only (no INSERT): `QA_LEDGER_RECONCILIATION_REVIEW_GATED.sql`

## 6. Automated test results

| Check | Result |
|-------|--------|
| `npm run typecheck` | PASS |
| ESLint (changed Academics reports/houses/mentors paths) | PASS |
| `npm run test:sql-writer-guard` | PASS (20/20) |
| Unit suite `tests/unit` | **731 files passed**, 1 failed (PHP env), 5738 tests passed / 1 failed / 7 skipped |
| Academics release migration contract tests | PASS |
| Academics section route coverage | PASS (after inventory update for houses/mentors/reports) |
| `npm run build` | PASS (Next.js 16.4.6) |

PHP failure (`php-issm-application-bridge.contract.test.ts`): environmental on this Windows agent — `Failed to initialize SQLite test DB` (PHP/PDO SQLite). Not Academics SQL. CI (`pr-checks.yml`) runs full `npm test`; Ubuntu runners typically have PHP available — verify on PR CI rather than waiving locally. Non-PHP bridge contract tests in the same file still execute.

## 7. Performance measurements (existing populated QA evidence)

Source: `docs/performance/evidence/FINAL_INTEGRATION_BENCH_2026-12-08T07-27-13-369Z.json` (QA `wfjfqrhrvfxhtehipnwv`, ~3000 Students retained):

- Student list p50/p95: 1487 / 1992 ms
- Pagination p50/p95: 1442 / 1537 ms
- Faculty list p50/p95: 1883 / 2165 ms
- Register search p50/p95: 1416 / 2036 ms
- Exact count p50/p95: 1379 / 3144 ms

Manual UAT 12 Dec 2026: Faculty performance confirmed fast; 30/30 role acceptance PASS.

## 8. Parallel development conflict status

- **No filename collision** with new Academics migrations `…160000/161000/162000` on `origin/main`.
- Main added `20261212150000` Admissions queue/InitPlan — complementary; already present locally for ordering.
- Shared auth / multi-login / Admissions bulk-import commits are **on main ahead of this branch** — integrate before PR; inspect merge carefully; no automatic security conflict resolution performed.
- GSA / Placements multi-campus migrations (`20261210110000`–`130000`) already shared history; Academics release does not overwrite them.

## 9. Intended Git diff summary (do not commit yet)

**Include**

- Three Academics release migrations + release inventory/rollback docs under `docs/performance/evidence/final-closure/release/`
- Final-closure evidence package (validated install/rollback SQL, UAT closure artifacts) as documentation
- Academics UI completion already present as untracked accepted routes: houses/mentors/reports hubs, loading shells, reports export API/service
- Test updates: release migration contract + route inventory
- `20261212150000` from main (ordering prerequisite) when syncing branch

**Exclude from Production migration path / secrets**

- QA benchmark membership/faculty forward SQL (keep as docs evidence only)
- Zips, credentials, `.env*`, identity passwords
- Atomic Timetable RPC proposals
- QA ledger INSERT (review-gated diagnostics only)

## 10. Proposed PR

**Title:** `[NIKHILESH] release(academics): P0 security functions, Student enrolment RLS, Document Compliance ensure`

**Description:**

```markdown
## Summary
- Ship Production-safe Academics DB migrations validated on QA (permanent install PASS 2026-12-12): eight security function corrections, non-recursive Student own-enrolment RLS, Document Compliance ensure (storage helpers + submissions scope_guard).
- Exclude all QA-only TEST memberships, dual-faculty fixtures, and Atomic Timetable RPC.
- Preserve Admissions/Placements/GSA/HR; no migration ledger mutation for prior SQL-Editor QA apply without separate authorization.

## Test plan
- [x] Local typecheck, ESLint (changed files), SQL writer guards, unit suite (PHP env fixture noted), production build
- [x] QA permanent install + 30/30 role UAT already completed (do not reinstall)
- [ ] Integrate latest origin/main before merge
- [ ] Production preflight: confirm 20261023* Document Compliance base presence/absence; confirm original eight-function checksum before apply; apply migrations in order; smoke Admin/Coordinator/Faculty/Student; verify no Atomic Timetable RPC
```

## 11. Risks / remaining blockers

1. **Branch behind `origin/main`** — must merge/rebase before push/PR.
2. **Production Document Compliance base** — `20261212162000` aborts if `20261023*` objects missing; Production may already have or lack them — preflight required.
3. **QA ledger drift** — permanent install applied without `schema_migrations` rows for new versions / possibly `20261023*`; use review-gated diagnostic only; do not auto-INSERT.
4. **PHP SQLite fixture failure** — environmental; confirm CI gate policy.
5. **`INTEGRATED_TIMETABLE_ALLOCATION_ENABLED`** — not present as an env flag in repo; Atomic Timetable RPC remains absent and app fails closed without it.

## 12. Deployment sequence (after authorization)

1. Integrate `origin/main` into this branch; resolve any app conflicts carefully.
2. Commit + push + open PR (authorization required).
3. CI green.
4. Production preflight read-only checks (checksums, compliance table presence, Admissions migrations preserved).
5. Apply migrations in version order (no bulk unsafe apply).
6. Post-deploy smoke: four Academics roles; Document Compliance routes; confirm Atomic RPC still absent.
7. Do **not** run QA benchmark membership/faculty forward on Production.

## Production post-deployment smoke checklist

- [ ] Academics Admin desk loads
- [ ] Coordinator desk loads
- [ ] Faculty classes/attendance reachable and fast
- [ ] Student own enrolment + own profile visible; opposite student blocked
- [ ] Document Compliance tables/policies present; repository documents unaffected
- [ ] Admissions Lead Desk / queue counts still healthy
- [ ] Placements / GSA campus switch unaffected
- [ ] Multi-login session behavior unchanged
- [ ] `save_timetable_slot_with_faculty_assignment` still absent
