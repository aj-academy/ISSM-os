# ISSM OS Performance QA — 2026-11-13

**Branch:** `perf/issm-navigation-filters-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-qa`  
**Base:** `origin/main` @ `93eb5a40`  
**Production changes:** **NONE**

---

## Comparison table

| Module | Before | After | Improvement | Validation |
|---|---|---|---|---|
| Navigation (pending affordance / no search refresh) | Dead click + full-tree refresh on search | Immediate pending style; search `push` only | Code-level: 1 refresh eliminated; feedback path local | PASS (unit + lint) |
| Admissions Applications filters | Bare `router.push`; no optimistic Round Status | `startTransition` + optimistic Round Status | Perceived filter feedback improved | PASS (lint/typecheck) |
| Applications list critical path | ~15 journey reads + analytics before paint | Journey + analytics deferred after paint | ~15 blocking reads + 1 analytics fan-out deferred | PASS (unit contracts) |
| Assessment Library | Page-local ops filter; no segment loader | Segment `loading.tsx` only | Partial — ops predicates still open | PARTIAL |
| Student / applicant search | Over-fetch joins on search path | List select narrowed; journey deferred | Payload + blocking reads reduced | PASS (unit) |
| Mobile (390px) | NOT MEASURED | NOT MEASURED | — | NOT MEASURED |
| Desktop browser timings | NOT MEASURED | NOT MEASURED | — | NOT MEASURED |

---

## Automated checks run

| Check | Result |
|---|---|
| `vitest` `tests/unit/admissions.applications-list-perf.test.ts` | PASS (4) |
| `vitest` `tests/unit/post-login-landing.test.ts` | PASS (15) |
| `tsc --noEmit` | PASS |
| ESLint on touched UI/nav/applications files | PASS after pending-state lint fixes |
| Production-mode `next build` | NOT RUN (deferred; use before Preview ship) |
| Playwright / live Preview browser | NOT RUN — no authorized QA Preview session in this assignment |

---

## Functional regression checklist

| Scenario | Status |
|---|---|
| Rapid repeated filter clicks | Code: `startTransition` + cancelled enrich/analytics effects — **logic review PASS**; live browser NOT MEASURED |
| Changing filters while prior request running | Cancel flags on deferred effects — review PASS; live NOT MEASURED |
| Clearing filters | `navigateWithFilters(clearAllFiltersHref)` — review PASS |
| Search with no matches | Unchanged empty state path — review PASS |
| Journey filters still server-enriched | Preserved `needsJourneyEnrich` path — unit asserts presence |
| Browser back/forward with filters | URL-driven filters unchanged — review PASS |
| Refresh with active filters | searchParams parse unchanged — review PASS |
| Expired session / permission | Guards retained; transient errors no longer fake `/unauthorized` |
| Cross-institution isolation | No RLS/bypass changes; institution_id filters retained |
| Desktop / 390px layouts | NOT MEASURED in browser |

---

## Security

| Control | Status |
|---|---|
| Auth required on Applications | PRESERVED |
| Admissions module gate | PRESERVED |
| Institution scoping on list/enrich/analytics | PRESERVED (`requireAdmissionsUser` + institution_id) |
| RLS disabled / bypass | **NONE** |
| Secrets in logs/reports | **NONE** |

---

## Remaining blockers for Production claim

1. Authenticated QA Preview browser measurement (cold/warm nav, filter p50/p95).
2. Production-mode build + smoke on Preview.
3. Follow-up work for Selected/Confirmed/Interviews pagination and Assessment ops server filters.
4. Explicit authorization before any DB index/migration work.

**Do not treat this branch as a Production fix until a separately authorized Preview deployment is verified.**
