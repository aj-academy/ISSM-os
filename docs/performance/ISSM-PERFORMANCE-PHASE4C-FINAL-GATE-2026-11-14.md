# ISSM OS — Phase 4C Final Performance Stabilization & Release Gate

**Date:** 2026-11-14  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-integration-qa`  
**Branch:** `perf/issm-performance-integration-phase4-20261113`  
**Measurement host:** `http://127.0.0.1:3394` (`next build` + `next start`)  
**Supabase:** QA only `wfjfqrhrvfxhtehipnwv` (not Production `ulfpefapjpglqrqbmgxp`)  
**Harness:** `scripts/qa/perf-phase4c-final-gate.mjs` — separated click-to-feedback / URL / RSC / useful-content / correct-results  
**Evidence:** `docs/performance/evidence/perf-phase4c-final-*.json`

**CTO_RELEASE_RECOMMENDATION: NO-GO**

Production deployment is not authorized. UX targets for Assessment / Applications search & status filter are not met on true useful-content boundaries. Preview SSO remains blocked. Stack landing still requires operator-led rebase of Draft #339 onto current `main`.

---

## 1. Prefetch strategy (Task 1)

| Strategy | Evidence | Verdict |
|---|---|---|
| Default Link prefetch (pre-4B) | ~22–24 sibling `?_rsc=` on soft-nav | Rejected — request inflation |
| `prefetch={false}` on sidebar + mobile bottom nav (4B) | Soft-nav docs=0; RSC storm cut | Keep |
| Extend `prefetch={false}` to Command Center `ClickableSurface` + KPI/summary/action cards (4C) | Interview soft-nav `rscLike` p50 **1** (was ~5–9); dashboard idle `_rsc` after settle **0** | **Adopted** |

**PREFETCH_STRATEGY:** Keep global Admissions nav + dashboard KPI `prefetch={false}`. Do not re-enable blanket prefetch. Targeted prefetch of a single next-route is optional later and was not required to beat the disabled strategy under controlled conditions.

**RSC_REQUEST_REDUCTION:** Dashboard idle storm eliminated (`idleRscAfterDashboardSettle: 0`). Soft-nav Interview `rscLike` p50 reduced to **1**. Assessment soft-nav `rscLike` p50 **5** (target route + residual deferred work), far below pre-4B ~22–24.

---

## 2. Assessment true-content path (Task 2)

### Critical-path breakdown (remaining)

| Stage | Finding |
|---|---|
| Auth / permission | `guardAdmissionsStaffRoute` + request-memoized writer; not the dominant cost once warm |
| Shared Admissions layout | Soft-nav within layout; layout chrome stays mounted |
| Assessment RSC query | **Single** minimal catalog select (`TEST_CENTER_NAV_COLUMNS`) — no attempt scan, no question marks, no `html_source` |
| Attempt stats / Assigned / Results | Deferred via `loadAssessmentCenterAttemptsAction` with `aria-busy` / `data-assessment-stats-pending` (zeros never presented as final) |
| Network / QA DB RTT | Dominant remaining cost for useful catalog paint (~2.4–2.5 s p50) |

### Changes shipped in 4C

- Removed attempt table scan from `getAssessmentCenterSnapshot`.
- Removed question marks aggregation from RSC; hydrate with attempts.
- Replaced bulky list select with `TEST_CENTER_NAV_COLUMNS` (no `html_source`).
- Collapsed schema readiness into the catalog select (no second probe query).
- UI shows `—` for attempt-derived KPIs / counts / marks until hydrate completes.

### Measured (desktop n=20, useful = Overview/Library catalog ready)

| Boundary | p50 (ms) | p95 (ms) |
|---|---:|---:|
| URL | 382 | — |
| Useful content (catalog) | **2476** | **2776** |
| Correct results (attempt stats) | **9092** | **11350** |

**Target (&lt;1 s useful p50): NOT MET.** Further cuts need approved indexes / edge region / caching — not done in this gate.

---

## 3. Applications filters & search (Task 3)

### Changes shipped in 4C

- When URL is not scoped by cycle/intake/programme, academic option lists are deferred with offerings/university chrome via `loadApplicationsFilterChromeAction`.
- Status-filter / default search RSC critical path is paginated `listApplications` only (+ create chrome when `mode=new`).

### Measured (desktop n=20, hard navigation)

| Scenario | useful p50 | useful p95 | correct p50 |
|---|---:|---:|---:|
| Status filter `?status=SUBMITTED` | **2984** | **3645** | 2994 |
| Search `?search=test` | **3192** | **3595** | 3211 |

**Target (&lt;1.5 s where feasible): NOT MET.** Remaining cost is list query + auth + hard document navigation, not filter chrome.

### Recommended indexes (NOT APPLIED — evidence only)

Prepare separately for operator approval (no migration in this gate):

1. `admission_applications (institution_id, status, updated_at desc)` covering status-filter list ordering.
2. Confirm existing search trigram / ILIKE support path; if missing, text-search acceleration for applicant name + application number (needs product sign-off).
3. `admission_met_tests (institution_id, updated_at desc) WHERE status <> 'ARCHIVED'` for Assessment catalog.

---

## 4. Measurement harness (Task 4)

Boundaries reported separately for every sample:

1. Click-to-feedback  
2. URL transition  
3. RSC response completion  
4. Useful-content readiness  
5. Correct-results readiness  

**Method notes**

- Soft-nav for Assessment / Interview; hard-nav for search / status filter.
- Desktop 1440×900 and mobile 390×844, isolated sequential runs, n=20 per scenario.
- Phase 4B Interview “&lt;1 s” soft useful was **inflated optimism**: the 4B diag waited for sidebar text `Assessment` even when targeting Interviews. Phase 4C waits for Interview page content / loading clear — true useful ~2.4 s.
- Applications correct-results no longer waits on deferred filter chrome.

---

## 5. Release blockers (Task 5)

| Gate | Status |
|---|---|
| Production-mode build | **PASS** (`next build` repeatedly green on this tip) |
| Perf unit contracts | **PASS** (applications list + assessment center + phase1) |
| Full remote CI on unpushed tip | **NOT RUN** — tip not pushed |
| Preview SSO / Deployment Protection | **BLOCKED** — browser hits Vercel login, not app `/login` |
| Preview → QA Supabase host | **UNVERIFIED via CLI** (secret redaction); local host **VERIFIED** QA |
| Production auth bypass | **NONE** — not attempted |
| Security / multi-institution | Query paths retain `institution_id`; no schema/RLS changes; live Preview cross-institution **NOT RUN** |
| Existing functionality | Attempt counts/marks/assignments/results/filters preserved; deferred UI uses pending affordances, not fake finals |

**REMOTE_PUSH:** Not performed. Operator must confirm Preview env vars bind exclusively to `wfjfqrhrvfxhtehipnwv` before any push that would auto-deploy Preview.

---

## 6. PR integration plan (Task 6) — do not merge / undraft / force-push

Current `main` tip observed: `6b56bef1` (merge #341 legacy login redirects) — **newer than the stack base**.

| PR | Base | Head | Draft | Mergeable vs its base |
|---|---|---|---|---|
| #339 | `main` | `perf/issm-navigation-filters-20261113` | Yes | **CONFLICTING** vs current main |
| #344 | #339 head | `perf/issm-applications-query-phase2-20261113` | Yes | MERGEABLE onto #339 |
| #345 | #344 head | `perf/issm-assessment-interview-phase3-20261113` | Yes | MERGEABLE onto #344 |

**Safe landing order (operator-executed):**

1. Rebase / merge current `main` into #339; resolve conflicts (prior art: `settleRouteAuthFailure` vs `redirectAdmissionsGuardFailure`, applications-workspace, admissions auth helpers).  
2. Fast-forward / rebase #344 onto refreshed #339.  
3. Fast-forward / rebase #345 onto refreshed #344.  
4. Cherry-pick or replay **Phase 4B + 4C** commits from `perf/issm-performance-integration-phase4-20261113` onto the tip of #345 (or open a fourth Draft PR based on #345).  
5. Re-verify QA Preview host + SSO path; undraft only after interactive Preview proof.  
6. Merge sequentially `main → #339 → #344 → #345 → (4B/4C)`.  

Do **not** merge the integration rehearsal branch directly to Production.

---

## 7. Scoreboard

```
PHASE4C_STATUS: COMPLETE (local) — targets not fully met; NO-GO for Production
PREFETCH_STRATEGY: KEEP prefetch={false} on Admissions nav + dashboard KPI surfaces
RSC_REQUEST_REDUCTION: idle dashboard _rsc=0; Interview soft rscLike p50=1 (was ~5–9 / pre-4B ~22+)
ASSESSMENT_P50_P95: useful 2476 / 2776 ms; correct 9092 / 11350 ms (desktop n=20)
INTERVIEW_P50_P95: useful 2420 / 2748 ms; correct 2635 / 2956 ms (desktop n=20; true content)
APPLICATION_SEARCH_P50_P95: useful 3192 / 3595 ms (desktop n=20)
STATUS_FILTER_P50_P95: useful 2984 / 3645 ms (desktop n=20)
DESKTOP_VALIDATION: PASS (isolated n=20 harness)
MOBILE_VALIDATION: PASS (390px n=20) — filter useful p50 2931; search 3245; interview 2394; assess 2446
FULL_CI: PARTIAL — local perf unit contracts PASS; remote CI not re-run on unpushed tip
PRODUCTION_BUILD: PASS
PREVIEW_SSO: BLOCKED (Vercel Deployment Protection)
QA_PREVIEW_ENV: Local VERIFIED QA; Preview host UNVERIFIED via CLI
SECURITY_REGRESSION: NONE observed in code paths; live Preview isolation NOT RUN
EXISTING_FUNCTIONALITY: PRESERVED (deferred accurate hydrate; no fake finals)
LOCAL_COMMIT: de353087 (Phase 4C); prior local 4B b9641f81 — branch ahead of origin by 2
REMOTE_PUSH: NOT DONE (Preview env safety unverified)
PR_INTEGRATION_PLAN: main → rebase #339 → #344 → #345 → replay 4B/4C; no auto-merge
REMAINING_BLOCKERS: UX targets unmet; Preview SSO; #339 conflicts with main; unpushed tip; index approvals
CTO_RELEASE_RECOMMENDATION: NO-GO
PRODUCTION_CHANGES: NONE
```

---

## 8. Operator actions required

1. SSO into any performance Preview and confirm `NEXT_PUBLIC_SUPABASE_URL` host is `wfjfqrhrvfxhtehipnwv` before mutations.  
2. Rebase Draft #339 onto current `main` and restack #344/#345.  
3. Decide whether to push this integration tip after Preview env proof.  
4. Review recommended indexes separately; do not ship unapproved migrations with this gate.
