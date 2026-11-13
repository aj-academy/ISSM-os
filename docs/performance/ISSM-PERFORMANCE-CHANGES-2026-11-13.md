# ISSM OS Performance Changes — 2026-11-13

**Branch:** `perf/issm-navigation-filters-20261113`  
**Base commit:** `93eb5a407b4cac9204d2abf7d4671f9a50844927` (`origin/main`)  
**Production changes:** **NONE**

---

## Summary of safe improvements shipped on this branch

1. Defer Business Journey snapshot fan-out off the default/search Applications list critical path; enrich visible rows after paint.
2. Defer Applications ops analytics off the RSC critical path (client action); keep Command Center drill journey preloaded when present.
3. Chunk Business Journey PostgREST `.in()` populations (150 ids).
4. Narrow `APPLICATION_LIST_SELECT` and cycles/intakes filter selects (no `*`).
5. Parallelize Applications page campus + timezone with list/chrome queries.
6. Remove redundant Admissions topbar `router.refresh()` after search `push`.
7. Immediate pending nav affordance on Admissions and module sidebars; keep accordion links mounted for prefetch.
8. Applications filter navigations use `startTransition` + optimistic Round Status selection.
9. Segment `loading.tsx` for assessments, confirmed, interviews, counselling.
10. Admissions route guards no longer map transient failures to `/unauthorized`.

---

## Files changed

### Server / data

| File | Change |
|---|---|
| `src/server/services/admissions/applications.ts` | Explicit list select; defer default/search journey enrich |
| `src/server/services/admissions/business-journey-snapshots.ts` | `selectInChunks` for all `.in()` satellite queries |
| `src/server/actions/admissions-applications-journey-enrich.ts` | **New** — post-paint journey column enrich |
| `src/server/actions/admissions-applications-analytics.ts` | **New** — deferred ops analytics action |
| `src/server/authz/admissions.ts` | `redirectAdmissionsGuardFailure` (fail open on transient errors) |
| `src/app/(protected)/admissions/applications/page.tsx` | Critical-path slim + parallel campus/timezone; no ops analytics await |

### Client / navigation / filters

| File | Change |
|---|---|
| `src/components/admissions/applications-workspace.tsx` | Deferred enrich/analytics; `startTransition` filters; optimistic Round Status |
| `src/components/admissions/applications-ops-analytics-view.tsx` | **New** — shared analytics view model (for deferred action typing) |
| `src/components/layout/issm-app-shell.tsx` | Search: `router.push` only |
| `src/components/layout/issm-sidebar-nav.tsx` | Pending nav + keep accordion links mounted |
| `src/components/admissions/nav/sidebar-nav-item.tsx` | Immediate pending active styling |
| `src/components/admissions/nav/sidebar-section.tsx` | Hide closed groups without unmounting links |

### Loading boundaries / tests / docs

| File | Change |
|---|---|
| `src/app/(protected)/admissions/assessments/loading.tsx` | **New** |
| `src/app/(protected)/admissions/confirmed/loading.tsx` | **New** |
| `src/app/(protected)/admissions/interviews/loading.tsx` | **New** |
| `src/app/(protected)/admissions/counselling/loading.tsx` | **New** |
| `tests/unit/admissions.applications-list-perf.test.ts` | **New** contracts |
| `docs/performance/ISSM-PERFORMANCE-*.md` | Audit / changes / QA reports |

---

## Behaviour preserved

- Journey filters (`businessRound` / `reachedRound` / `roundStatus`) still enrich on the server before paginating (correct funnel totals).
- Institution scoping and `requireAdmissionsUser` / route guards remain enforced.
- Premium Applications table/card UI and analytics hrefs retained.
- No Production migrations, RLS edits, or env changes.

---

## Validation follow-up (this gate)

- Removed unused `applications-analytics-panel.tsx` (CI lint failure on PR #339).
- Allowlisted `perf/issm-navigation-filters-20261113` for Vercel Preview-only builds.
- Added `scripts/qa/perf-339-navigation-filters.mjs` + desktop evidence JSON.
- Production `next build` verified PASS locally.

## Intentionally not changed (higher risk / needs follow-up)

- SQL-backed journey round columns / materialized view
- Selected / Confirmed / Interviews full-set pagination rewrite
- Assessment Library ops tab server predicates
- Applications **search** collect-all-then-join redesign (measured p50 ~13 s local QA)
- Status-filter RSC cost reduction beyond current deferrals (measured p50 ~7.4 s)
- Assessments / Interviews list critical-path slim (measured p50 ~8.3 s)
- Removing `force-dynamic` from shared layouts
- Lazy-loading communication overrides inside `requireAdmissionsUser`
- Equivalent parent-commit baseline rebuild for wall-clock before/after
