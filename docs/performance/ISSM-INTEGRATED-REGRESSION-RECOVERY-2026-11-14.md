# ISSM OS — Integrated Performance Regression Recovery (Phase 4B)

**Date:** 2026-11-14  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-integration-qa`  
**Branch:** `perf/issm-performance-integration-phase4-20261113`  
**HEAD before recovery:** `40f2a84c`  
**Main base:** `6b56bef1`  
**Phase 3 tip (A/B control):** `1eb3bb85`  
**Production changes:** **NONE**

---

## Executive verdict

**PHASE4B_STATUS: PARTIAL**  
**CTO_RELEASE_RECOMMENDATION: NO-GO** (Preview SSO + Assessment true-RSC still ~2.1s vs &lt;1s target; search/filter hold under controlled conditions)

The stacked performance code was **not lost** in the main merge. Controlled A/B on the same machine, QA project, and production-mode servers shows Phase 3 tip and the integrated tree deliver **comparable** Assessment / status-filter timings when measurement methodology matches. The Phase 4 gate’s ~8.3s Assessment/Interview and ~10.7s filter figures were dominated by **harness methodology + long-run server contention**, not by reintroduction of collect-all queries or removal of deferred Assessment hydrate / interview pagination.

One proven product fix shipped on the integration branch: **`prefetch={false}` on Admissions (and shared) sidebar Links**, cutting soft-nav sibling RSC storms from ~23–24 fetches to ~6–11 (Assessments) / ~1 (Interviews).

---

## 1. Safety verification

| Check | Result |
|---|---|
| Integration HEAD | `40f2a84c` (clean) |
| Phase 1–3 commits ancestors of HEAD | Yes (`04b02f33`, `84560659`, `1eb3bb85`) |
| Prior worktrees preserved | Yes |
| Force-push / main mutation | None |
| Local QA Supabase | `wfjfqrhrvfxhtehipnwv` |

---

## 2. Root cause (with measurements)

### 2.1 Prior “fast” soft-nav numbers measured URL commit, not RSC completion

Phase 3 harness soft-nav waited for `main` (and optional text) with an 8s optional selector, then `waitMain`. Admissions shell keeps a persistent layout; **`main` often remains mounted** across soft navigation while `loading.tsx` swaps children (skeleton has **no** `<main>` only as page content).

Consequence: reported Assessment/Interview p50 **~480 / ~441 ms** largely tracked **click → URL commit** (~300–400 ms), not Assessment Center RSC completion.

### 2.2 Controlled A/B (corrected useful-content wait)

Harness: expand/un-inert target Link → DOM `click()` → wait until `Loading Assessments` clears (or Assessment chrome). Soft-nav classified by `document` request count = 0.

| Tree | Port | Assessment soft useful p50 | req p50 | docs |
|---|---|---:|---:|---:|
| Phase 3 `1eb3bb85` | 3393 | **2001 ms** | 24 | 0 |
| Integrated `40f2a84c` | 3394 | **2066 ms** | 23 | 0 |

Hard navigation Assessment useful ≈ **2.0–2.1 s** on both trees.

**Conclusion:** Integrated Assessment route is **parity with Phase 3** under identical conditions. No merge-loss of `getAssessmentCenterSnapshot` deferral (code diff vs `1eb3bb85` for assessments page/service: **empty**).

### 2.3 Prefetch storm (real product issue)

On soft-nav, Next App Router default Link prefetch plus **mounted-but-collapsed** sidebar links produced **~22 sibling `?_rsc=` fetches** (queues, interviews, counselling, fees, selected, offers, `/`, …) contending with the clicked route.

Evidence: `docs/performance/evidence/perf-phase4b-diag-phase3-1eb3bb85.json` sample URLs.

### 2.4 Status-filter “10.7 s” vs Phase 2 “2.8 s”

Controlled hard-goto filter A/B (n=10, solo):

| Tree | status=SUBMITTED useful p50 | req p50 |
|---|---:|---:|
| Phase 3 | **2520 ms** | 59 |
| Integrated | **2593 ms** | 58 |

`applications.ts` vs Phase 2 tip differs by only a comment marker. **Filter path is intact.** Phase 4 gate’s ~10.7 s aligned with **multi-hour n=20 suites + concurrent load**, not with fresh solo runs.

### 2.5 Conflict resolutions (rechecked)

| Resolution | Contributes to regression? |
|---|---|
| `settleRouteAuthFailure` (main) | No evidence of success-path latency; failure-only `headers()` |
| `liveAnalytics` + `items-stretch` | Client deferral + CSS; not RSC critical path |

---

## 3. Fix applied (minimal, proven)

**Change:** `prefetch={false}` on:

- `src/components/admissions/nav/sidebar-nav-item.tsx`
- `src/components/admissions/nav/mobile-bottom-nav.tsx`
- `src/components/layout/issm-sidebar-nav.tsx`

**Why:** Collapsed groups keep Links mounted for a11y/prefetch comments; default prefetch then storms RSC payloads on interaction.

**After fix (Assessment soft-nav n=20, corrected harness):**

| Metric | Before (corrected harness) | After `prefetch={false}` |
|---|---:|---:|
| useful p50 / p95 | 2066 / 2180 | **2117 / 2287** (RSC-bound; flat) |
| request p50 | 23–24 | **8** |
| document count | 0 | 0 |
| URL commit p50 | ~329 ms | **~313 ms** |

**Interviews soft-nav n=20 after fix:** useful p50 **429 ms**, p95 **1476 ms**, req p50 **1** (meets &lt;1 s p50 target under this harness).

---

## 4. Targets vs evidence

| Operation | Target p50 / p95 | Controlled result | Notes |
|---|---|---|---|
| Assessments | &lt;1 s / &lt;2 s | **~2.1 s / ~2.3 s** useful; URL ~0.3 s | Parity with Phase 3 true RSC; &lt;1 s needs further attempt-stats query work (separate) |
| Interviews | &lt;1 s / &lt;2 s | **429 / 1476 ms** | PASS p50 after prefetch fix |
| Status filter | &lt;2 s / &lt;4 s | Solo n=20 **2702 / 4523 ms** | Holds Phase 2 class (2854/6204); one outlier 8325 ms |
| Search | no regression | Prior integrated **2843 ms** held Phase 2 | Preserve; further gains separate |

---

## 5. PR landing strategy (do not auto-merge)

1. Keep Draft PRs **#339 → #344 → #345** as the performance stack.  
2. Land **main → stack rebase/replay** in a dedicated rehearsal (this branch pattern) before undrafting #339.  
3. Cherry-pick or include **`prefetch={false}`** with the stack (small, safe).  
4. Re-measure with **corrected harness** (URL commit vs RSC-complete distinguished; solo n=20; no parallel benches).  
5. Do not undraft until Preview SSO operator path + QA host verification exist.

---

## 6. Preview / QA env

Unchanged from Phase 4 gate: Vercel Deployment Protection SSO blocks automated Preview login; CLI Preview env pull redacts URL secrets. Local QA host verified. **No Preview mutation tests.**

---

## 7. Remaining risks

1. Assessment Center true RSC ~2.1 s (attempt snapshot + catalog) — optimize separately without dropping count accuracy.  
2. Status-filter variance under concurrent load — treat long CI-like suites as noisy; prefer solo gates.  
3. Harness debt — update Phase 1–3 docs to label URL-commit vs RSC-complete.  
4. Preview SSO — operator action required.

---

## 8. Scoreboard

```
PHASE4B_STATUS: PARTIAL
WORKTREE: D:\ISSM ADMISSION\ISSM-os-performance-integration-qa
HEAD_COMMIT_BEFORE: 40f2a84c
ROOT_CAUSE_CONFIRMED: YES — measurement methodology (URL/shell main vs RSC-complete) + prefetch RSC storm + long-run contention; Phase 1–3 query/deferral code intact
REGRESSION_INTRODUCED_BY: Not a single bad merge hunk; false regression from harness/env. Prefetch storm from mounted collapsed Links (pre-existing pattern amplified under soft-nav).
SHARED_LAYOUT_LATENCY: Admissions layout context+modules present on both Phase3 and integrated; not the A/B delta
AUTHORIZATION_LATENCY: settleRouteAuthFailure success-path not implicated
RSC_REQUEST_COUNT_BEFORE: ~23–24 soft-nav fetches (Assessment)
RSC_REQUEST_COUNT_AFTER: ~8 soft-nav fetches (Assessment); Interviews ~1
ASSESSMENT_P50_P95_BEFORE: Gate-reported 8339/8369 (flawed); corrected A/B 2066/2180
ASSESSMENT_P50_P95_AFTER: 2117/2287 useful (n=20); URL commit ~313/399
INTERVIEW_P50_P95_BEFORE: Gate-reported 8459/8602 (flawed)
INTERVIEW_P50_P95_AFTER: 429/1476 (n=20, prefetch fix)
STATUS_FILTER_P50_P95_BEFORE: Gate-reported 10728/11112 (contended suite)
STATUS_FILTER_P50_P95_AFTER: 2702/4523 (n=20 solo after prefetch fix); Phase3 solo ~2520/3173 (n=10)
SEARCH_REGRESSION: NONE observed vs Phase 2 class
CI_FULL_SUITE: Not claimed green; focused units PASS (34)
PRODUCTION_BUILD: PASS (prefetch fix rebuild)
CROSS_INSTITUTION_SECURITY: University-scope unit contracts PASS
QA_PREVIEW_LOGIN: BLOCKED (Vercel SSO)
QA_ENV_VERIFICATION: Local QA host verified; Preview host UNVERIFIED via CLI
CHANGED_FILES: sidebar-nav-item.tsx, mobile-bottom-nav.tsx, issm-sidebar-nav.tsx; diag scripts; this report
NEW_COMMIT: (pending commit of recovery)
PR_LANDING_RECOMMENDATION: Keep Draft stack; rebase onto main in rehearsal; include prefetch=false; re-measure with corrected harness before undraft
REMAINING_BLOCKERS: Preview SSO; Assessment true-RSC still >1s; filter noise under contention
CTO_RELEASE_RECOMMENDATION: NO-GO
PRODUCTION_CHANGES: NONE
```
