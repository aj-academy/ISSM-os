# ISSM OS — P0 Query Recovery (Phase 2) — 2026-11-13

**Branch:** `perf/issm-applications-query-phase2-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-critical-path-qa`  
**Base:** verified remote head `04b02f33` of `perf/issm-navigation-filters-20261113` (PR #339)  
**Stacked Draft PR target:** PR #339 feature branch (not `main`)  
**Production changes:** **NONE**  
**Schema migrations applied:** **NONE**

---

## Verdict

**PHASE2_STATUS: PARTIAL**

Application search and status-filter wall times improved materially versus PR #339 local evidence, but engineering targets (p50 &lt; 1.5 s / p95 &lt; 3 s) are **not yet met**. Assessment/Interview soft-nav remains ~8.3–8.5 s; only safe shared parallelization shipped here — full module recovery needs a separate branch.

---

## Measured comparison (local production-mode, QA Supabase `wfjfqrhrvfxhtehipnwv`)

Harness: `scripts/qa/perf-339-navigation-filters.mjs` and `scripts/qa/perf-phase2-critical.mjs`  
Host: `http://127.0.0.1:3392` (`next start`)  
Evidence:

- `#339` desktop: `docs/performance/evidence/perf-339-optimized-1440x900.json`
- Phase2 desktop critical (n=20): `docs/performance/evidence/perf-339-phase2-1440x900.json`
- Phase2 smoke (n=2): `docs/performance/evidence/perf-339-phase2-smoke-1440x900.json`
- Phase2 mobile critical (n≈20): `docs/performance/evidence/perf-339-phase2-390x844.json`

### Desktop 1440×900

| Scenario | #339 p50 / p95 | Phase2 p50 / p95 | Notes |
|---|---:|---:|---|
| Soft-nav Dashboard → Applications | 134 / 195 | 140 / 257 (full suite) | Remains fast |
| Soft-nav Applications → Leads | 356 / 1798 | 330 / 426 (full suite) | Improved p95 |
| Status filter `SUBMITTED` (hard nav) | **7407 / 20659** | **2854 / 6204** | ~2.6× / ~3.3× better; still above target |
| Search no-match | **12993 / 18678** | **3097 / 3893** | ~4.2× / ~4.8× better; p50 still above 1.5 s |
| Soft-nav Assessments | 8348 / 8417 | **8375 / 8625** | Unchanged class (~8.4 s) |
| Soft-nav Interviews | 8360 / 8430 | **8406 / 8549** | Unchanged class (~8.4 s) |
| Hard-nav Applications | 3283 / 4381 | 4195 / 9091 (earlier full suite) | Chrome deferral not yet in that full-suite hard-nav sample |

Baseline `30afd37d` equivalent local n=20 was **not re-run** in this gate (same constraint as #339 QA note).

### Mobile 390×844 (phase2 critical)

| Scenario | Phase2 p50 / p95 | trialsOk |
|---|---:|---:|
| Status filter `SUBMITTED` | 3176 / 11732 | 18/20 |
| Search no-match | 3123 / 6704 | 20/20 |
| Soft-nav Assessments | 8417 / 8633 | 19/20 |
| Soft-nav Interviews | 8435 / 8660 | 10/20 (later trials hit transient server stalls; class still ~8.4 s) |

---

## Root causes (confirmed)

### APPLICATION_SEARCH_ROOT_CAUSE

`listApplications` search used **collect-all**:

1. Exact-count + bounded page collect of every matching applicant id  
2. Per 40-id chunk: fat `APPLICATION_LIST_SELECT` count + collect **all** matching applications  
3. Merge/sort in JS, then slice the page  

No-match searches still paid applicant ILIKE + application-number collect-all overhead and full page chrome (offerings/universities joins).

**Fix shipped:** institution-scoped PostgREST `or(application_number.ilike, applicant_id.in.(…))` + `range` + lightweight `id` count when applicant ids ≤ 120; stub-only collect + page hydrate fallback for larger sets; deferred offerings/university/campus chrome after paint.

### STATUS_FILTER_ROOT_CAUSE

`status=SUBMITTED` already hit the SQL `eq` + page path, but:

1. Count used the **fat joined select**  
2. RSC always loaded **open offerings + university options + awarding universities + campus + timezone** in parallel with the list  
3. Harness uses **hard navigation**, so every trial pays full document + RSC cost  

**Fix shipped:** split `id` head-count from joined page select; defer heavy filter chrome on list/search/status paths.

Journey-derived filters (`businessRound` / `reachedRound` / `roundStatus`) still require stub collect + snapshot enrich — schema denormalization proposed below (not applied).

### ASSESSMENT_NAVIGATION_ROOT_CAUSE

`getAssessmentCenterSnapshot` loads full MET catalog, **all** attempts, **all** question marks, then hydrates every related application (chunked). Parallelizing the first three round-trips did not move wall time off ~8.4 s — payload/hydrate dominates. Interviews still **collect-all** with nested joins for the workspace.

**Shipped:** Promise.all for tests/attempts/questions; interview page parallel university + list; lightweight interview counts.  
**Not shipped:** pagination/windowing of assessment attempts or interview rows (separate Draft PR plan).

---

## Database request reduction

| Path | Before (#339) | After (phase2) |
|---|---|---|
| Search (typical, ≤120 applicant ids) | 1 applicant count + N applicant pages + (1 + M) fat app collects | 1 applicant page-loop (no prior count) + **1** light count + **1** joined page |
| Default / status list | 1 fat select+count | **1** light count + **1** joined page (parallel) |
| Journey filter prefilter | Fat collect-all rows | Stub columns only; hydrate **page** after filter |
| Assessment snapshot startup | Sequential 3 queries | Parallel 3 queries (hydrate still sequential chunks) |

---

## Schema / index proposals (NOT APPLIED)

| Proposal | Expected benefit | Read/write | RLS | Risk / rollback |
|---|---|---|---|---|
| Composite `(institution_id, status, created_at desc, id desc)` on `admission_applications` | Faster status filter + default list | Read-heavy win; write slightly costlier | Unchanged if RLS already institution-scoped | Low; drop index |
| Trigram/GIN on `application_number` and applicant name/email/mobile (institution-scoped where possible) | Cut ILIKE scan time for search | Write cost on text columns | Must remain tenant-safe | Medium; validate `EXPLAIN` on QA |
| Denormalized `business_round_id` / `round_status` on applications (or materialized view) | Journey filters become SQL `eq` + range (eliminate enrich-all) | Write path must maintain on journey events | Same institution RLS | Medium–high; needs dual-read cutover + rollback column drop |

No unrestricted RPCs proposed.

---

## CI failure investigation (PR #339)

CI `quality` failed 3 source-string / filesystem-walk tests:

1. `admissions.lead-activity-tracking` — expected `Open WhatsApp` in `lead-crm-workspace.tsx`  
2. `student-communication-permissions` — expected `cannot be replaced` in composer source  
3. `crm-persistent-shell` — found `window.location` hard-nav in `lead-list-contact-actions.tsx`

**Local on this branch (and #339 head):** all three **PASS**.  
**CI merge behavior:** PR targets `main`; failures match **merge-base skew** with communications/CRM files not touched by the perf PR (CI reported offender path absent of `window.location` on this branch).  

**Remediation:** do not weaken tests; rebase/reconcile #339 (or phase2 stack) with current `main` communications UI, or land a dedicated test-expectation sync PR that updates string contracts to the live labels **with product sign-off**. Unrelated to Applications query changes.

---

## QA Preview authentication blocker

Vercel Preview for #339 is **Ready**, but automated Playwright login previously timed out waiting for the password field (30–90 s). Local production-mode login against QA succeeds (~7–12 s). Treat Preview measurement as a **separate validation track**; do not bypass auth. Likely causes: Preview protection interstitial, hydration delay, or selector readiness — not credential hardcoding.

---

## Functional / security regression (spot)

| Check | Status |
|---|---|
| Search fields preserved (name/email/mobile/application_number) | PASS (code + unit contracts) |
| Institution scoping on all list/search/hydrate queries | PASS (`.eq("institution_id", …)` retained; no service-role client) |
| Journey filter semantics unchanged (enrich then filter) | PASS (stub + hydrate) |
| Typecheck / production build | PASS |
| Unit: applications university-scope + service | PASS |
| Unit: CI-suspect trio locally | PASS |
| Cross-institution caching introduced | NONE |

---

## Remaining blockers

1. Status filter / search still above 1.5 s p50 under QA latency + hard-nav chrome (cycles/intakes/programmes still on RSC).  
2. Assessment/Interview ~8.4 s needs dedicated pagination/windowing PR.  
3. Indexes / denormalized journey columns require explicit migration authorization.  
4. Preview automated login still blocked.  
5. PR #339 CI trio needs merge reconciliation with `main`, not test weakening.

---

## CTO merge recommendation

**Do not merge to Production.** Keep as **stacked Draft** onto #339. Accept phase2 for query-path correctness + measured search/filter gains; schedule Assessment/Interview recovery and authorized index migrations as follow-ons after Preview login and CI merge skew are cleared.
