# ISSM OS Performance Audit — 2026-11-13

**Branch:** `perf/issm-navigation-filters-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-qa`  
**Base:** `origin/main` @ `93eb5a407b4cac9204d2abf7d4671f9a50844927`  
**Environment:** Code inspection + unit contracts on isolated worktree. Live QA Preview browser timings: **NOT MEASURED** (no authorized Preview session in this run).  
**Production changes:** **NONE**

---

## 1. Isolation and base selection

| Check | Result |
|---|---|
| Main working tree left untouched | PASS (`D:\ISSM ADMISSION\ISSM-os` remains on `main`) |
| Dedicated worktree created | PASS |
| Feature branch | `perf/issm-navigation-filters-20261113` tracking `origin/main` at creation |
| Related unmerged perf work | `fix/admissions-performance-phase2-20261112` and `feature/application-wide-performance-optimization` exist but are not on main; portable patterns adapted onto current premium UI |

---

## 2. Modules and screens audited

| Module / screen | Audit method | Priority findings |
|---|---|---|
| Admissions Applications list | Code + request graph | Default path ran ~15 journey satellite queries before paint; `select(*)`; analytics on critical path |
| Application detail | Route/layout review | Layout auth + heavy detail joins (secondary) |
| Command Center / dashboard | Code | Primary/secondary Suspense already good; snapshot `.in()` unbounded |
| Leads desk | Code | Secondary waterfall for attribution extras |
| Assessment Library / assessments | Code | Ops tabs filter current page only; loading boundary missing |
| Interviews / Confirmed / Selected | Code | Over-fetch then client filter/paginate |
| Queues | Code | Sequential hydrate chunks |
| Placement lists / Users directory | Code | Already improved on main via #338 |
| Shared nav / sidebar / topbar search | Code | No pending affordance; accordion unmounted links; search called `router.refresh()` |
| Auth / admissions guards | Code | Request `cache()` present; transient errors mapped to `/unauthorized` |

---

## 3. Confirmed root causes (evidence-backed)

1. **Applications critical path fan-out** — `listApplications` always called `loadBusinessJourneySnapshots` (~15 PostgREST `.in()` reads) before returning the page, including default and search paths that do not need journey filters.
2. **Applications ops analytics on RSC critical path** — `getApplicationsOperationsAnalytics` scanned scoped populations inside the same `Promise.all` as the table, delaying first useful content.
3. **Unbounded `.in()` populations** — `loadBusinessJourneySnapshots` passed full id arrays without chunking; large institutions risk URL/body blowups and hangs.
4. **Over-fetching** — `APPLICATION_LIST_SELECT` started with `*`; cycles/intakes filter chrome used `select("*")`.
5. **Sequential page waterfalls** — timezone resolved before the main `Promise.all`; campus label awaited after it.
6. **Click-to-feedback gaps** — sidebar links had no pending state; accordion groups unmounted closed `Link`s (no prefetch); Admissions topbar search did `router.push` + `router.refresh()` (full RSC tree invalidation).
7. **Filter UX** — Applications discrete filters used bare `router.push` without `startTransition` / optimistic selection.

---

## 4. Measured timings

### 4.1 Local production-mode (authorized QA Supabase) — optimized build

- Host: `next start` @ `http://127.0.0.1:3391`
- Commit measured: `c8dbe8ae`
- Desktop viewport 1440×900, **n=20** successful trials per scenario
- Evidence: `docs/performance/evidence/perf-339-optimized-1440x900.json`
- Pre-optimization parent baseline (same harness): **NOT MEASURED**
- Deployed Vercel Preview: allowlisted and **Ready** at `https://issm-os-git-perf-issm-navigation-fil-bdbf45-ajacademys-projects.vercel.app`; automated login/measurement **blocked** (login password field not found) — Preview wall-clock timings remain **NOT MEASURED**
- Mobile 390×844 (n=20): evidence `docs/performance/evidence/perf-339-optimized-390x844.json`

| Interaction | Baseline | Optimized p50 | Optimized p95 | Notes |
|---|---|---|---|---|
| Soft-nav feedback (Dashboard→Applications) | NOT MEASURED | 3.9 ms | 9.1 ms | rAF proxy; meets &lt;100 ms |
| Soft-nav useful (Dashboard→Applications) | NOT MEASURED | 134 ms | 195 ms | Persistent shell; low document request count |
| Soft-nav useful (Applications→Leads) | NOT MEASURED | 356 ms | 1798 ms | |
| Status filter useful (`SUBMITTED`) | NOT MEASURED | 7407 ms | 20659 ms | Misses 800 ms / 1.5 s targets |
| Search useful (no match) | NOT MEASURED | 12993 ms | 18678 ms | Search path still expensive |
| Soft-nav Assessments | NOT MEASURED | 8348 ms | 8417 ms | |
| Soft-nav Interviews | NOT MEASURED | 8360 ms | 8430 ms | |
| Hard-nav Applications | NOT MEASURED | 3283 ms | 4381 ms | |

### 4.2 Production-mode build

`npm run build` **PASS** on the performance worktree after replacing the invalid `node_modules` junction with `npm ci`.

---

## 5. Avoidable API / query reduction (code-level)

| Path | Before (per default Applications load) | After | Reduction |
|---|---|---|---|
| Business Journey satellites on default/search list | ~15 PostgREST reads before paint | 0 on critical path; ≤15 after paint for visible page only | **~15 avoidable blocking reads eliminated from RSC** |
| Ops analytics population scan | On critical path with table | Deferred client action | **1 heavy fan-out deferred** |
| Topbar search | `push` + full-tree `refresh` | `push` only | **1 full RSC refresh eliminated per search** |
| Snapshot `.in()` for large id sets | Single unbounded `.in()` per table | Chunked at 150 ids | Prevents hang/timeout class failures |
| List select payload | `*` + joins | Explicit list columns | Smaller rows on every list/search fetch |

---

## 6. Database / index recommendations (proposal only — not applied)

Do **not** apply to Production without separate authorization.

1. Persist denormalized current business round / round status on `admission_applications` (or a materialized view) so journey filters use SQL `eq` + `.range` instead of enrich-all-then-slice.
2. Composite indexes for common list predicates: `(institution_id, created_at desc, id desc)`, `(institution_id, status, created_at desc)`, offering/programme filter joins as confirmed by `EXPLAIN` on QA.
3. Count aggregates RPC for Assessment Center / Command Center stock KPIs to replace repeated exact head counts.

Rollback: drop new columns/views/indexes via reverse migration; keep application code able to fall back to snapshot derivation until cutover.

---

## 7. Compatibility risks with active feature branches

| Branch / area | Risk |
|---|---|
| `fix/admissions-performance-phase2-20261112` | Overlaps intentionally; this branch re-ports patterns onto premium UI main |
| Premium UI feature branches still open | Low — this work is based on merged premium main |
| Assessment library ops branches | Medium — ops tab server predicates still outstanding |
| Communications / WhatsApp / email worktrees | Low — no messaging paths changed |

---

## 8. Remaining bottlenecks

1. Journey-filter path still enrich-all-then-slice (correctness-preserving).
2. Selected / Confirmed / Interviews unbounded materialization.
3. Assessment Library ops tabs still page-local.
4. Layout `force-dynamic` + full admissions authz (including communication overrides) on every soft nav.
5. Live browser p50/p95 still required on QA Preview before Production claim.

---

## 9. Production deployment status

**NONE.** No Production env, migration, RLS, or config changes. Optimization exists only on the isolated branch/worktree until a separately authorized Preview verification and merge.
