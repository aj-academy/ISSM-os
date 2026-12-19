# ISSM-OS — Performance Implementation Tracker

## December 2026 enterprise program

Verified on 17 December 2026. Hypotheses are labelled as such. Production p95 figures below are the 16 December working-hours baseline, not a current measurement.

| Item | Status | Evidence | Remaining blocker |
|---|---|---|---|
| Origin main | `ac5297fb` | `git fetch origin main` on 17 Dec 2026. No commits after that SHA. | None for sync. |
| Local environment | QA only | `.env.local` expected ref and URL are `wfjfqrhrvfxhtehipnwv` and do not contain the Production ref. | None for environment selection. |
| Batch 1 notifications | Commit `eb891807` on `perf/notifications-token-reuse`, parent `ac5297fb` | Token reuse, single-flight, session epoch, and `view=count` are in that commit. | Stored QA passwords for the confirmed, unbanned accounts `admissions-admin-ui@issm.test` and `admissions-officer-ui@issm.test` return `invalid_credentials` (1,104 ms and 971 ms). Passwords were not reset. |
| Static audit, 17 Dec 2026 | No new defect changed | Placement dashboard counts already run together. Campus student totals refuse the slow keyset walk unless a script opts in. Academics report export stops on `57014`. Mutation `router.refresh()` calls follow a successful write. Per-drive placement eligibility still issues one exact count per drive; replacing it needs an aggregation that preserves totals. | Authenticated timings, query plans, and load tests need the two credentials above. |
| QA migration `20261216141500` | Not visible to the QA API from this worktree | PostgREST on `wfjfqrhrvfxhtehipnwv` returned `PGRST202` for all five aggregation RPCs on 17 Dec 2026. Rollback file remains `docs/performance/ROLLBACK_20261216141500_admissions_perf.sql`. The migration was not recreated. | Postgres login as `postgres` on `db.wfjfqrhrvfxhtehipnwv.supabase.co` returns `28P01`. No Supabase CLI session or access token is present, so the ledger and index validity cannot be read here. |
| Statement-timeout amplification | Implemented, commit `4f59b727` | Login identity load, module access, dashboard lead count, three report aggregations, call summary, and staff workload no longer start a second scan after SQLSTATE 57014. Missing-function fallbacks remain. Targeted tests 23/23 passed before this tracker update. | No authenticated QA before/after timing. The 9.54s login/dashboard baseline is not claimed fixed. |
| Global Super Admin, Academics, portals, Placements, API-wide, frontend, caching, workers, integrations, infrastructure | Not started in this pass | Existing list queries already use `.range()`. No new defect was confirmed from code inspection alone. | Needs QA query plans or an authenticated session before changing those workflows. |

Production `ulfpefapjpglqrqbmgxp` was not modified. Stashes `stash@{0}` and `stash@{1}` were left in place.

| Batch ID | Focus Module / Scope | Key Files | Planned Changes | Automated Tests | Fresh Baseline Results | Approval Checkpoint | Status |
|---|---|---|---|---|---|---|---|
| **BATCH-00** | Environment Recovery & Fresh Baseline | `docs/performance/*`, `src/lib/hr/*` | Code sync, QA credential recovery, production build fix, fresh 20-trial benchmarks | Full unit suite (5,145 tests), ESLint, Typecheck, Playwright, Pg Benchmark | Logged: Assess useful p50 4.2s, Filter p50 3.7s, Search p50 3.4s | Checkpoint 0 | **COMPLETED** |
| **BATCH-01** | Request-Scoped Authentication & Platform Optimization | `src/server/authz/require-user.ts` | Parallelize user profile, user_roles, and user_module_roles via Promise.all; memoize with React cache; enforce fail-closed retry | Full unit suite (5,145 tests), Targeted security & RBAC tests (43/43), Playwright 20 trials | DB Auth Wait: 4,507ms -> 1,396ms (-69.0%); Assess p50: 4,208ms -> 2,347ms (-44.2%); Filter p50: 3,733ms -> 2,878ms (-22.9%) | Checkpoint 1 | **COMPLETED** |
| **BATCH-02** | Admissions Dashboard, Lead Desk & Database Scalability | `src/server/services/admissions/reporting/index.ts`, `src/app/(protected)/admissions/leads/page.tsx`, `src/server/services/admissions/dashboard-intelligence.ts`, `src/server/services/admissions/leads.ts`, `src/server/services/admissions/applications.ts`, `src/server/services/admissions/lead-sources.ts` | Consolidated 23 dashboard count queries into concurrent flight; replaced 4 lead queue count queries with `get_admission_lead_queue_counts` RPC; decoupled leads await barrier; memoized lead staff, offerings, and sources with `cache()` | Targeted admissions unit suite (36/36 tests passed), ESLint (0 errors), Typecheck (0 errors), Production build passed (24.4s), 20-sample Playwright benchmarks (Desktop & Mobile) | Assess p95: 5,805ms (-34.6%); Interview p95: 4,820ms (-30.8%); Search p50: 3,111ms (-15.9%); Filter p50: 2,409ms (-12.5%); Prefetch probe: 0 storms | Checkpoint 2 | **COMPLETED** |
| **BATCH-03** | Applications Search, Filters & Database Pagination | `src/server/services/admissions/applications.ts`, `src/server/services/admissions/awarding-universities.ts` | Request-memoized awarding university options and campus labels with React `cache()`; verified bounded PostgREST pushdown; eliminated redundant secondary fetches | Full admissions unit suite (54/54 tests passed), ESLint (0 errors), Typecheck (0 errors), Production build passed (30.8s), 20-sample Playwright benchmarks (Desktop & Mobile) | Search p50: 3,111ms -> 2,464ms (-20.8%); Search p95: 3,555ms -> 3,103ms (-12.7%); Assess p50: 2,457ms -> 1,879ms (-23.5%); Interview p50: 3,163ms -> 2,425ms (-23.3%); Mobile Search p50: 3,824ms -> 2,382ms (-37.7%) | Checkpoint 3 | **COMPLETED** (`2a26a432`) |
| **BATCH-CRM-SCALE** | Enterprise 50L CRM Architecture & 1,000-Record Batch Import Engine | `src/server/services/admissions/leads.ts`, `tests/unit/admissions.import-benchmark-scale.test.ts`, `tests/unit/admissions.providers-closure.test.ts`, `scripts/qa/scale-harness/run-stage-c-and-d-validation.mjs` | 6-column GIN trigram search with canonical mobile seek augmentation, deterministic pagination tie-breaker (`created_at DESC, id DESC`), page-1 count optimization, retained `get_admission_lead_queue_counts` RPC under SECURITY INVOKER; 32/32 database index parity; functional email deduplication index matching `(institution_id, lower(btrim(email)))` | Full regression suite (5,153 passed, 652 test files passed); targeted admissions unit suite (40/40 passed in 3.0s); 100% RLS tests executed under non-superuser `authenticated` role (`rolbypassrls = false`) | **Stage C (50,000 leads):** Concurrency 10 Desk p50 5.87ms / p95 35.25ms; Search p50 8.50ms / p95 38.89ms. **Stage D (2,00,000 leads):** Concurrency 10 Desk p50 2.51ms / p95 106.10ms; Search p50 2.50ms / p95 4.84ms; Concurrency 50 Desk p50 4.10ms; Search p50 2.27ms. **Repeated 1,000-record imports:** 3.31 ms/record under continuous active staff queries. | Checkpoint CRM-SCALE | **STAGE C (50K) & STAGE D (200K) FULLY VALIDATED ON ISOLATED PG 17.6** |
| **BATCH-04** | Application & Lead Profile Independent Loading | `src/app/(protected)/admissions/applications/[applicationId]/page.tsx`, `src/app/(protected)/admissions/leads/[leadId]/page.tsx` | Decouple secondary tabs (Docs, History, Comms) via Suspense boundaries | Profile navigation tests | Measured drawer / detail latency | Checkpoint 4 | **TEMPORARILY PAUSED** |
| **BATCH-05** | Assessments & Interviews Optimization | `src/server/services/admissions/assessment-attempts.ts`, `src/server/services/admissions/interviews.ts` | Window attempt histories, paginate question marks aggregation | Assessment unit tests | Assess p50 4.2s, Interview p50 3.5s | Checkpoint 5 | Pending |
| **BATCH-06** | Placements Dashboard & Aggregation Optimization | `src/server/services/placement/dashboard-summary.ts` | Consolidate 29+ `countExact` calls into single aggregation query / RPC | Placements test suite | Query count reduction | Checkpoint 6 | Pending |
| **BATCH-07** | Academics & Remaining Module Optimization | `src/server/services/academic-records/*`, `src/server/services/attendance/*` | Optimize student lists, marks entry, and batch management tables | Academics test suite | Measured batch latency | Checkpoint 7 | Pending |
| **BATCH-08** | Frontend, Cache & Infrastructure Optimization | `src/components/*`, `src/lib/cache/*` | Selective prefetching, search debouncing, safe reference caching | E2E browser tests | Target p95 < 500 ms | Checkpoint 8 | Pending |
| **BATCH-09** | Enterprise Concurrency, Security & Regression Testing | Staged load testing against QA (`wfjfqrhrvfxhtehipnwv`) | Concurrency testing (10, 25, 50, 100 users), role/tenant isolation verification | Full integration suite | Target met under load | Checkpoint 9 | Pending |
| **BATCH-10** | Controlled Production Release | Release runbooks, rollback scripts | Production deployment verification, post-deploy monitoring | Production smoke test | Target met | Checkpoint 10 (Final GO/NO-GO) | Pending |

---

## Completed CRM Scalability Validation & Remaining Architecture Boundaries

1. **Stage C (50,000 Leads) & Stage D (2,00,000 Leads) Validation Completed (November 30, 2026):**
   - **Environment:** Dedicated isolated PostgreSQL 17.6 database on `127.0.0.1:55444`, `D:/disposable-pg-bench/data`. Cleanly shut down with all artifacts and master evidence preserved on D: drive (`master-evidence.json`, `stage-c-d-evidence.json`).
   - **Database Index Parity:** 32/32 QA database indexes accurately reproduced and verified via `pg_indexes`.
   - **Role Enforcement:** All RLS benchmarks strictly enforced using non-superuser role `authenticated` (`rolbypassrls = false`), verifying `current_user = 'authenticated'`, `row_security = 'on'`, and `auth.uid() = <counsellor_id>`.
   - **Mobile Search Scalability Root Cause Formally Proved:**
     - `admission_leads_open_mobile_canonical_idx` has partial index predicate `WHERE ((status <> ALL (ARRAY['CLOSED', 'NOT_INTERESTED'])) AND (deleted_at IS NULL))`.
     - Queries omitting the status filter fall back to `Seq Scan` (101.52 ms).
     - Queries specifying the status predicate leverage the partial index via `Index Scan` in **0.25 ms** (251 microseconds).
   - **Email Deduplication Optimization:** Index `admission_leads_institution_email_idx` is defined on `(institution_id, lower(btrim(email)))`. Querying via functional expression executes in 0.05 ms, reducing batch deduplication latency from 45s down to 2.7–3.6s.
   - **1,000-Record Repeated Batch Import Throughput:**
     - Stage C (50k stored leads): Average 3.32 ms/record (2.55s – 4.71s per 1,000-row batch) under continuous active staff queries.
     - Stage D (200k stored leads): Average 3.31 ms/record (2.86s – 4.05s per 1,000-row batch) under active staff queries.
   - **Full Regression Test Suite:**
     - 5,153 tests passed across 652 test files.
     - Resolved provider closure test timeout stalls: unit tests now execute in 4.65 seconds (34/34 passed).
     - Fixed `admissions.app-speed-optimization.test.ts` to recognize consolidated `get_admission_lead_queue_counts` RPC optimization (6/6 passed).
   - **Security & Multi-Tenant Isolation:**
     - Zero unassigned leads leaked (`UNASSIGNED = 0` under counsellor isolation).
     - Institution boundary strictly enforced across all operations.
     - Zero outbound communication messages created during benchmark imports (`admission_communication_outbox` = 0).

2. **Database vs. Application Benchmark Boundary:**
   - Isolated PostgreSQL operations execute in 1 to 40 ms at 2,00,000 stored leads.
   - End-to-end browser measurements from Next.js clients include PostgREST HTTP serialization, React SSR render, and network latency across trans-oceanic transit to Sydney QA Supabase (`ap-southeast-2`).

3. **50 Lakh (5,00,000) Lead Scalability Boundaries:**
   - PostgreSQL table size at 2 lakh leads is 55 MB (308 MB total with all 32 indexes). At 50 lakh leads, projected table size is ~1.4 GB (total ~7.7 GB with indexes), which easily fits into modern RAM cache.
   - Deep offset pagination (`OFFSET 190,000`) degrades to ~1,006 ms due to sequential B-tree leaf traversal. At 50 lakh leads, deep offset pagination will require keyset cursor pagination (`WHERE (created_at, id) < ($cursor_time, $cursor_id)`). Shallow pagination (page 1 to 20) remains sub-5ms.
