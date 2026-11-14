# ISSM OS — Performance Integration Gate (Phase 4)

**Date:** 2026-11-13  
**Branch:** `perf/issm-performance-integration-phase4-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-integration-qa`  
**Integration HEAD (evidence):** `dc2e9816`  
**Main base:** `6b56bef1`  
**Production changes:** **NONE**

---

## Executive verdict

**PHASE4_STATUS: PARTIAL**  
**CTO_RELEASE_RECOMMENDATION: NO-GO**

The stacked performance PRs merge cleanly onto current `main` in an isolated rehearsal, CI label skew is explained, and production-mode build/typecheck pass. Integrated local QA timings show **search holds Phase 2 gains**. Phase 4B controlled A/B (`docs/performance/ISSM-INTEGRATED-REGRESSION-RECOVERY-2026-11-14.md`) shows the ~8–10 s Assessment/Interview/filter figures were largely **harness methodology + long-run contention**, not loss of Phase 1–3 query/deferral code; `prefetch={false}` on Admissions nav Links cuts sibling RSC storms. Preview remains SSO-blocked. Do not merge, undraft, or ship to Production on this gate.

---

## 1. Isolated worktree and stack verification

| Item | Evidence |
|---|---|
| Worktree | `D:\ISSM ADMISSION\ISSM-os-performance-integration-qa` |
| Branch | `perf/issm-performance-integration-phase4-20261113` |
| Base | `origin/main` @ `6b56bef1` |
| Stack tip incorporated | `origin/perf/issm-assessment-interview-phase3-20261113` @ `1eb3bb85` (PR #345) |
| Prior worktrees | Preserved (`ISSM-os-performance-qa`, `…-critical-path-qa`, `…-assessment-interview-qa`) |
| Force-push / main mutation | None |

### PR relationship (verified via `gh pr view`)

| PR | Base → Head | Draft | Mergeable vs its base |
|---|---|---|---|
| #339 | `main` → `perf/issm-navigation-filters-20261113` | Yes | **CONFLICTING** vs current main |
| #344 | #339 branch → `perf/issm-applications-query-phase2-20261113` | Yes | MERGEABLE |
| #345 | #344 branch → `perf/issm-assessment-interview-phase3-20261113` | Yes | MERGEABLE |

Expected stack `main → #339 → #344 → #345` remains the intended chain. `#339` is stale vs latest main (other agents landed CI label fixes, auth settle helpers, KPI stretch, academics/placements). Integration rehearsal = **latest main + full #345 tip**.

---

## 2. Merge conflicts (resolved in rehearsal only)

| File | Conflict | Resolution |
|---|---|---|
| `src/server/authz/admissions.ts` | `settleRouteAuthFailure` (main) vs `redirectAdmissionsGuardFailure` (perf) | **Kept main** settle helper (transient failures must not look like denial). Removed unused redirect helper. |
| `src/components/admissions/applications-workspace.tsx` | `analytics` + `items-stretch` (main) vs `liveAnalytics` + `aria-busy` (perf) | **Combined:** `liveAnalytics` + `aria-busy` + `items-stretch`. |
| Follow-up lint | Unused alias + setState-in-effect on chrome sync | Render-time prop sync when server chrome is non-empty; eslint clean. |

No business-rule overrides. No CRM/comms/authz semantics intentionally changed beyond preferring main’s settle helper.

---

## 3. CI root cause (previously reported trio)

Observed on PR #339 CI run `43373558391` (quality / unit tests):

| Test | CI assertion | Root cause |
|---|---|---|
| `admissions.lead-activity-tracking` | expected `'Open WhatsApp'` | UI label renamed to personal **"WhatsApp"** composer; test on older tip still expected legacy string |
| `student-communication-permissions` | expected `'cannot be replaced'` | Source-string expectation drifted (copy moved / reworded on main) |
| `crm-persistent-shell` | `lead-list-contact-actions.tsx` hard navigation | Contact-actions path / expectation skew vs main composers |

**Classification:** merge-skew / source-string expectations vs newer main admissions UI — **not** a performance-stack functional regression.

Main already contains fixes: `564d7783`, `e43cce9c`, `c73ac700`. On the integrated tree those three suites **PASS** (plus related lead/WhatsApp composers).

**CI_RESULT (integrated local):** PASS for the reported trio + applications-list-perf + university-scope + assessments-interviews university filter (53/53 in focused run). Full GitHub `PR checks` workflow was not re-run as a GitHub PR for this rehearsal branch.

---

## 4. QA Preview configuration

| Check | Result |
|---|---|
| Integration Preview allowlisted | Yes — `perf/issm-performance-integration-phase4-20261113` in `scripts/vercel-ignore-build.mjs` (Preview-only) |
| Deployment | Ready — `https://issm-87qgiqvbi-ajacademys-projects.vercel.app` (sha `a368d8c3` lineage; later `dc2e9816` pushed) |
| Access | **Vercel SSO / Deployment Protection** — browser lands on `vercel.com/login`, not app `/login` |
| Preview Supabase host via CLI | **UNVERIFIED** — `vercel env pull --environment=preview` wrote `[SENSITIVE]` placeholders for secret-scoped values including URL |
| Local measurement env | **VERIFIED QA** — `NEXT_PUBLIC_SUPABASE_URL` host `wfjfqrhrvfxhtehipnwv.supabase.co` (not Production `ulfpefapjpglqrqbmgxp`) |
| Interactive Preview mutation tests | **STOPPED** — SSO + unverified Preview DB isolation |

**PREVIEW_LOGIN:** BLOCKED (Vercel access protection; password-field timeout root cause = never reached app login form).

Manual QA path: owner SSO into Preview, then confirm Supabase host is QA before any mutation. Do not use Production.

---

## 5. Build and security gates (integrated tree)

| Gate | Result |
|---|---|
| `npm ci` | PASS |
| `tsc --noEmit` | PASS |
| ESLint (resolved workspace + ignore script) | PASS after chrome sync fix |
| Focused unit / university-scope / CRM shell / lead-activity | PASS |
| `next build` (production mode) | PASS (Next.js 16.4.3) |
| Local `next start` :3394 against QA | PASS |
| Production env / DB / RLS / messaging | **Unchanged** |
| Cross-institution unit contracts | PASS (`admissions.applications.university-scope`, `admissions.assessments-interviews.university-filter`) |

---

## 6. End-to-end speed verification

**Environment:** local production-mode (`next build` + `next start`), QA Supabase `wfjfqrhrvfxhtehipnwv`, desktop **1440×900**, **n=20** per scenario.  
**Harness:** `scripts/qa/perf-phase4-integration.mjs`  
**Evidence:** `docs/performance/evidence/perf-phase4-phase4-int-1440x900.json`  
**Do not claim Production speed from these numbers.**

### Desktop 1440×900 (verified)

| Scenario | trialsOk | useful p50 / p95 (ms) | req p50 | vs prior phase evidence |
|---|---:|---|---:|---|
| Dashboard → Applications | 20/20 | **8103 / 8272** | 38 | Phase1 soft-nav **134 / 195**, req 3 — **REGRESSED** |
| Applications search (no match) | 20/20 | **2843 / 3864** | 25 | Phase2 **3097 / 3893** — **HOLDS** |
| Status filter SUBMITTED | 20/20 | **10728 / 11112** | 87 | Phase2 **2854 / 6204** — **REGRESSED** |
| Applications → Leads | 20/20 | **8358 / 8421** | 25 | Phase1 **356 / 1798**, req 5 — **REGRESSED** |
| Assessment Overview | 20/20 | **8339 / 8369** | 23 | Phase3 **480 / 737**, req 6 — **REGRESSED** |
| Assessment Library tab (hard goto) | 20/20 | 10210 / 10392 | 45 | Full document path; still slow |
| Assessment Assigned tab | 20/20 | 10195 / 10371 | 47 | Full document path; Assigned still heavy |
| Assessment Results tab | 20/20 | 10199 / 10519 | 53 | Full document path; Results still heavy |
| Interview listing | 20/20 | **8459 / 8602** | 20 | Phase3 **441 / 660**, req 7 — **REGRESSED** |
| Interview filter SCHEDULED | 20/20 | 10746 / 10959 | 45 | Slow |
| Interview pagination page=2 | 20/20 | 10759 / 11150 | 41 | Slow |
| Selected listing | 20/20 | 8456 / 8555 | 26 | Soft-nav still ~8.4s useful |
| Confirmed listing | 20/20 | 8199 / 8296 | 21 | Soft-nav still ~8.2s useful |

Click-to-feedback (soft-nav rAF proxy) remains **~3–7 ms** (UI pending state). The failure mode is **click-to-useful-content** and **request volume**, not feedback paint.

### Mobile 390×844 (verified)

**Evidence:** `docs/performance/evidence/perf-phase4-phase4-int-390x844.json` (n=20, commit `dc2e9816`).

| Scenario | trialsOk | useful p50 / p95 (ms) | req p50 |
|---|---:|---|---:|
| Dashboard → Applications | 20/20 | **8146 / 8195** | 28 |
| Applications search (no match) | 20/20 | **2866 / 3160** | 22 |
| Status filter SUBMITTED | 20/20 | **10842 / 11717** | 76 |
| Applications → Leads | 19/20 | **8767 / 9002** | 30 |
| Assessment Overview | 20/20 | **8551 / 8662** | 24 |
| Assessment Library / Assigned / Results | 20/20 | ~10.6–10.6 / ~10.7–11.3 | 50–58 |
| Interview listing | 20/20 | **8487 / 8546** | 21 |
| Interview filter SCHEDULED | 20/20 | 10599 / 10809 | 47 |
| Interview pagination page=2 | 18/20 | 204 / 11759 (bimodal; warm soft path vs cold) | 18 |
| Selected listing | 19/20 | **8374 / 9042** | 27 |
| Confirmed listing | 20/20 | **8096 / 8114** | 21 |

Mobile mirrors desktop: search holds Phase 2 class; soft-nav/filter remain ~8–11s useful-content. Not Production evidence.

### Interpretation (verified vs assumed)

- **Verified:** search path still benefits from Phase 2 OR+range recovery on this integrated tree.  
- **Verified:** soft-nav request counts are far higher than Phase 1/3 soft-nav flights → useful-content ~8s floor across many modules.  
- **Assumed / open:** whether main’s shell/auth settle path, accordion visibility + harness click fallback, or RSC fan-out after main merges is the primary soft-nav multiplier — needs a focused soft-nav flight vs document-navigation diagnosis before another optimization PR.  
- **Verified:** Phase 3 deferral / interview pagination **code is present** on the integration branch; wall-clock soft-nav no longer matches Phase 3 isolated evidence.

---

## 7. Functional / security regression (read-mostly)

| Area | Result |
|---|---|
| Applications list perf contracts (deferred journey marker) | PASS |
| University / institution scope (applications) | PASS |
| Assessments / interviews university filter | PASS |
| Lead activity / communication permission source contracts | PASS (after main label alignment) |
| CRM persistent shell hard-nav contract | PASS |
| Auth guards | Prefer main `settleRouteAuthFailure` |
| Preview cross-institution live | NOT RUN (SSO + isolation uncertain) |
| Mutation workflows | NOT RUN on Preview; local benches were read/navigation only |

---

## 8. Remaining performance bottlenecks (follow-up proposal — not in this branch)

Prioritize by measured impact on the integrated tree:

1. **Soft-nav useful-content ~8s / elevated request counts** across Applications, Leads, Assessment, Interview, Selected, Confirmed — restore single-digit RSC flights before further query work.  
2. **Status-filter p50 ~10.7s** (worse than Phase 2 local) — re-profile PostgREST count/select under integrated main; consider indexes / denormalized status tallies (migration separately reviewed).  
3. **Search p50 ~2.8s** — still above product targets; query/index follow-up.  
4. **Assessment Assigned/Results** hard navigations ~10s — keep deferral; avoid full-set hydrate on tab entry; optional progressive load.  
5. **Selected/Confirmed** — server pagination + lighter list projection.  
6. **Authorized DB indexes / denormalization** — separate SQL review; **do not apply in this assignment**.

`MIGRATIONS_REQUIRED:` proposal only — **none applied**.

---

## 9. Integration commits (rehearsal branch only)

1. Merge `origin/perf/issm-assessment-interview-phase3-20261113` into main-based rehearsal (conflict resolutions above).  
2. `fix(perf): allow Phase 4 integration Preview and restore deferred-enrichment contract marker.`  
3. `fix(perf): clear Applications workspace eslint regressions after stack merge.`  

Draft PRs #339 / #344 / #345 remain **Draft / unmerged**. Production unchanged.

---

## 10. Scoreboard

```
PHASE4_STATUS: PARTIAL
INTEGRATION_WORKTREE: D:\ISSM ADMISSION\ISSM-os-performance-integration-qa
MAIN_BASE_COMMIT: 6b56bef1
PR_339_STATUS: Draft OPEN; CONFLICTING vs current main; Preview existed for branch tip; CI unit trio failed on stale tip (label skew)
PR_344_STATUS: Draft OPEN; MERGEABLE onto #339; Vercel ignored (not allowlisted)
PR_345_STATUS: Draft OPEN; MERGEABLE onto #344; Vercel ignored; stack tip used for integration
MERGE_CONFLICTS: 2 files resolved in rehearsal (auth settle + liveAnalytics/items-stretch); no business overwrites
CI_ROOT_CAUSE: Source-string / composer-label / contact-actions expectation skew vs newer main (not perf logic)
CI_RESULT: PASS on integrated tree for previously failing trio + perf/university contracts (local clean-install)
PRODUCTION_BUILD: PASS
QA_PREVIEW_ENV_VERIFIED: PARTIAL — Preview Ready + allowlisted; Supabase host UNVERIFIED from CLI; local QA host verified
PREVIEW_LOGIN: BLOCKED — Vercel Deployment Protection SSO (app login never reached)
APPLICATION_SEARCH_P50_P95: 2843 / 3864 ms (desktop local QA; holds Phase 2)
APPLICATION_FILTER_P50_P95: 10728 / 11112 ms (desktop local QA; regresses vs Phase 2)
ASSESSMENT_P50_P95: 8339 / 8369 ms soft-nav Overview (desktop; regresses vs Phase 3 480/737)
INTERVIEW_P50_P95: 8459 / 8602 ms soft-nav listing (desktop; regresses vs Phase 3 441/660)
ASSIGNED_RESULTS_VALIDATION: Code deferral present; hard-tab timings ~10.2s useful — not Phase-3 soft-nav class
INTERVIEW_PAGINATION_VALIDATION: Pagination path exercises; useful ~10.8s on hard goto — functional path OK, speed poor
CROSS_INSTITUTION_SECURITY: Unit contracts PASS; live Preview cross-institution NOT RUN
MOBILE_VALIDATION: PASS harness (390×844 n=20); search ~2866/3160; soft-nav/filter same ~8–11s class as desktop — evidence JSON committed
FUNCTIONAL_REGRESSION: No intentional business-rule breakage found in merge; focused units PASS
REMAINING_PERFORMANCE_BOTTLENECKS: Soft-nav request inflation; status-filter p95/p50; Assigned/Results hydrate; Selected/Confirmed pagination; search still > target
MIGRATIONS_REQUIRED: None applied (indexes/denorm proposal only, separate review)
INTEGRATION_CHANGES_COMMITTED: Yes (rehearsal branch only; Draft PRs untouched)
CTO_RELEASE_RECOMMENDATION: NO-GO
PRODUCTION_CHANGES: NONE
```
