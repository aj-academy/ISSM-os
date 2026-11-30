# ISSM-OS — Performance Implementation Tracker

| Batch ID | Focus Module / Scope | Key Files | Planned Changes | Automated Tests | Fresh Baseline Results | Approval Checkpoint | Status |
|---|---|---|---|---|---|---|---|
| **BATCH-00** | Environment Recovery & Fresh Baseline | `docs/performance/*`, `src/lib/hr/*` | Code sync, QA credential recovery, production build fix, fresh 20-trial benchmarks | Full unit suite (5,145 tests), ESLint, Typecheck, Playwright, Pg Benchmark | Logged: Assess useful p50 4.2s, Filter p50 3.7s, Search p50 3.4s | Checkpoint 0 | **COMPLETED** |
| **BATCH-01** | Request-Scoped Authentication & Platform Optimization | `src/server/authz/require-user.ts` | Parallelize user profile, user_roles, and user_module_roles via Promise.all; memoize with React cache; enforce fail-closed retry | Full unit suite (5,145 tests), Targeted security & RBAC tests (43/43), Playwright 20 trials | DB Auth Wait: 4,507ms -> 1,396ms (-69.0%); Assess p50: 4,208ms -> 2,347ms (-44.2%); Filter p50: 3,733ms -> 2,878ms (-22.9%) | Checkpoint 1 | **COMPLETED** |
| **BATCH-02** | Admissions Dashboard, Lead Desk & Database Scalability | `src/server/services/admissions/reporting/index.ts`, `src/app/(protected)/admissions/leads/page.tsx`, `src/server/services/admissions/dashboard-intelligence.ts`, `src/server/services/admissions/leads.ts`, `src/server/services/admissions/applications.ts`, `src/server/services/admissions/lead-sources.ts` | Consolidated 23 dashboard count queries into concurrent flight; replaced 4 lead queue count queries with `get_admission_lead_queue_counts` RPC; decoupled leads await barrier; memoized lead staff, offerings, and sources with `cache()` | Targeted admissions unit suite (36/36 tests passed), ESLint (0 errors), Typecheck (0 errors), Production build passed (24.4s), 20-sample Playwright benchmarks (Desktop & Mobile) | Assess p95: 5,805ms (-34.6%); Interview p95: 4,820ms (-30.8%); Search p50: 3,111ms (-15.9%); Filter p50: 2,409ms (-12.5%); Prefetch probe: 0 storms | Checkpoint 2 | **COMPLETED** |
| **BATCH-03** | Applications Search, Filters & Database Pagination | `src/server/services/admissions/applications.ts`, `src/server/services/admissions/awarding-universities.ts` | Request-memoized awarding university options and campus labels with React `cache()`; verified bounded PostgREST pushdown; eliminated redundant secondary fetches | Full admissions unit suite (54/54 tests passed), ESLint (0 errors), Typecheck (0 errors), Production build passed (30.8s), 20-sample Playwright benchmarks (Desktop & Mobile) | Search p50: 3,111ms -> 2,464ms (-20.8%); Search p95: 3,555ms -> 3,103ms (-12.7%); Assess p50: 2,457ms -> 1,879ms (-23.5%); Interview p50: 3,163ms -> 2,425ms (-23.3%); Mobile Search p50: 3,824ms -> 2,382ms (-37.7%) | Checkpoint 3 | **COMPLETED** (`2a26a432`) |
| **BATCH-CRM-SCALE** | Enterprise 50L CRM Architecture & 1,000-Record Batch Import Engine | `src/server/services/admissions/leads.ts`, `tests/unit/admissions.import-benchmark-scale.test.ts`, `supabase/migrations/*` | Targeted search column targeting (phone/email/id), page 1 deterministic count resolution, single-pass RPC queue counts in `getLeadStatusCounts()`, keyset pagination design, 1,000-record batch import benchmark | 48/48 lead import unit tests passed, 14/14 leads service/authz tests passed, 8/8 leads UI tests passed, 4/4 scale benchmark tests passed | 1,000-record import benchmark: 726.7 ms (10 chunks x 100 rows, 0.73 ms/row, +14.5MB heap). 10k leads historical: 10,674ms p95. Target at 50L: Search < 500ms, Filters < 800ms, Pagination < 800ms | Checkpoint CRM-SCALE | **APPLICATION OPTIMIZATIONS COMPLETED (Migrations Awaiting Approval)** |
| **BATCH-04** | Application & Lead Profile Independent Loading | `src/app/(protected)/admissions/applications/[applicationId]/page.tsx`, `src/app/(protected)/admissions/leads/[leadId]/page.tsx` | Decouple secondary tabs (Docs, History, Comms) via Suspense boundaries | Profile navigation tests | Measured drawer / detail latency | Checkpoint 4 | **TEMPORARILY PAUSED** |
| **BATCH-05** | Assessments & Interviews Optimization | `src/server/services/admissions/assessment-attempts.ts`, `src/server/services/admissions/interviews.ts` | Window attempt histories, paginate question marks aggregation | Assessment unit tests | Assess p50 4.2s, Interview p50 3.5s | Checkpoint 5 | Pending |
| **BATCH-06** | Placements Dashboard & Aggregation Optimization | `src/server/services/placement/dashboard-summary.ts` | Consolidate 29+ `countExact` calls into single aggregation query / RPC | Placements test suite | Query count reduction | Checkpoint 6 | Pending |
| **BATCH-07** | Academics & Remaining Module Optimization | `src/server/services/academic-records/*`, `src/server/services/attendance/*` | Optimize student lists, marks entry, and batch management tables | Academics test suite | Measured batch latency | Checkpoint 7 | Pending |
| **BATCH-08** | Frontend, Cache & Infrastructure Optimization | `src/components/*`, `src/lib/cache/*` | Selective prefetching, search debouncing, safe reference caching | E2E browser tests | Target p95 < 500 ms | Checkpoint 8 | Pending |
| **BATCH-09** | Enterprise Concurrency, Security & Regression Testing | Staged load testing against QA (`wfjfqrhrvfxhtehipnwv`) | Concurrency testing (10, 25, 50, 100 users), role/tenant isolation verification | Full integration suite | Target met under load | Checkpoint 9 | Pending |
| **BATCH-10** | Controlled Production Release | Release runbooks, rollback scripts | Production deployment verification, post-deploy monitoring | Production smoke test | Target met | Checkpoint 10 (Final GO/NO-GO) | Pending |

---

## Outstanding Performance Regressions & Technical Verification Gaps

1. **Applications Filter p95 Variance:**
   - Recorded at 5,187 ms (Desktop) and 5,014 ms (Mobile).
   - Reconciled: 85% of samples (17/20) settled between 1,957 ms and 3,001 ms. 3 tail outliers (up to 7,505 ms) caused by inter-region cold connections to QA Supabase in Sydney (`ap-southeast-2`).
2. **Test Scope Discrepancy:**
   - 54 tests run in BATCH-03 covered the 3 modified unit test files, not the complete 655-file repository unit suite. Full regression suite is designated for BATCH-09.
3. **Deep Offset Pagination & Scalability Failure:**
   - Empirical proof from `scripts/qa/scalability-benchmark-results.json`: at 10,000 leads, Lead Desk composite degrades to 10,674 ms p95.
   - At 50 lakh leads, offset pagination will take 3,000–8,000 ms. Keyset / cursor pagination is mandatory.
4. **Sub-5ms Query Plans on Small Datasets Caveat:**
   - Query plans < 5 ms in development/QA are an artifact of tables fitting in CPU L3/RAM cache. At 50L rows with 32 indexes (working set ~22 GB), disk I/O and sequential scans will dominate unless partitioned and indexed with partial B-trees.
5. **Two Lakh Bulk Import Readiness:**
   - **Status: STRICT NO-GO.**
   - Blocked by `MAX_BYTES = 2MB`, `MAX_ROWS = 2,000` in `src/server/services/imports/parse-file.ts`, Vercel 4.5 MB body limit, and sequential row-by-row PostgREST queries (1.2M queries / 50 hours).
6. **Fifty Lakh Lead Scalability Readiness:**
   - **Status: STRICT NO-GO.**
   - Blocked by 32 unpartitioned indexes, table-wide `countExact` scans, and offset pagination.
