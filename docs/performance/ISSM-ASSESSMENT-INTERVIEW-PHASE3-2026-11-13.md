# ISSM OS — Assessment & Interview Phase 3 Recovery — 2026-11-13

**Branch:** `perf/issm-assessment-interview-phase3-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-assessment-interview-qa`  
**Base:** `84560659` (`perf/issm-applications-query-phase2-20261113` / PR #344)  
**Stacked Draft PR target:** Phase 2 branch (`perf/issm-applications-query-phase2-20261113`)  
**Production changes:** **NONE**  
**Schema migrations applied:** **NONE**

---

## Verdict

**PHASE3_STATUS: PASS**

Soft-nav to Assessments and Interviews dropped from ~8.4 s (Phase 2) to **~0.45–0.48 s p50** (desktop n=20) by removing blocking hydrate/collect-all from the RSC critical path. Stats remain computed from full lightweight attempt snapshots (no misleading totals).

---

## Confirmed root causes

### Assessment

`getAssessmentCenterSnapshot` previously:

1. Loaded all MET attempts (fat columns).
2. Loaded all question marks.
3. **Hydrated every related application** via chunked nested joins (~N/40 round-trips) **before paint**.
4. Sequentially probed schema + service-role code allocator.

Overview/Library only needed tests + aggregate stats. Assigned/Results needed hydrated rows but not on the soft-nav critical path.

### Interview

`listInterviews` previously:

1. **Collect-all** with fat nested select (`*`) via `collectBoundedPages`.
2. Attached interviewer names for **every** interview.
3. Applied `upcomingOnly` in JavaScript after full materialization.

Listing UI only needs one page.

---

## Fixes shipped

| Area | Change |
|---|---|
| Assessment RSC | Stats + catalog from lightweight attempts; **no** application hydrate on critical path |
| Assessment client | `loadAssessmentCenterAttemptsAction` hydrates Assigned/Results after paint |
| Assessment Create | `loadAssessmentCodesReadyAction` probes code allocator on demand |
| Interviews list | Database-backed pagination (`INTERVIEW_LIST_PAGE_SIZE=50`) + SQL upcoming filter |
| Interviews select | Explicit columns (no `*`) |
| Interviews mine | Stub id/schedule collect + hydrate **page only** |
| Interviews UI | Previous/Next pagination controls |

---

## Measured comparison

### Baseline (Phase 2, local prod QA, desktop)

From `docs/performance/evidence/perf-339-phase2-1440x900.json` / phase2 critical:

| Scenario | p50 | p95 |
|---|---:|---:|
| Soft-nav Assessments | **8375 ms** | **8625 ms** |
| Soft-nav Interviews | **8406 ms** | **8549 ms** |

### Phase 3 optimized (local prod QA, n=20)

Desktop 1440×900 (`perf-phase3-phase3-1440x900.json`):

| Scenario | p50 | p95 | feedback p50 |
|---|---:|---:|---:|
| Soft-nav Assessments | **480 ms** | **737 ms** | 3 ms |
| Soft-nav Interviews | **441 ms** | **660 ms** | 3 ms |

Mobile 390×844 (`perf-phase3-phase3-390x844.json`):

| Scenario | p50 | p95 |
|---|---:|---:|
| Soft-nav Assessments | **465 ms** | **563 ms** |
| Soft-nav Interviews | **477 ms** | **619 ms** |

Targets (p50 &lt; 2 s / p95 &lt; 4 s / feedback &lt; 100 ms): **PASS**.

---

## Database request reduction

| Path | Before | After |
|---|---|---|
| Assessment soft-nav | tests + attempts + questions + **hydrate all apps** + schema + service RPC | tests + attempts + questions + schema (parallel); hydrate deferred |
| Interview soft-nav | count + collect-all fat pages + name hydrate for all | light count + **one** fat page + name hydrate for page |

---

## Schema / index proposals (NOT APPLIED)

| Proposal | Benefit | Risk |
|---|---|---|
| `(institution_id, scheduled_at desc, id desc)` on `admission_interviews` | Faster paginated list | Low; drop index |
| `(institution_id, status, scheduled_at desc)` | Faster upcoming filter | Low |
| `(institution_id, met_test_id)` / `(institution_id, status)` on `admission_met_attempts` | Faster attempt snapshots + counts | Low |

---

## Functional / security

- Assessment overview stats still use **all** lightweight attempts (accurate counts).
- Assigned/Results hydrate after paint with same institution-scoped queries.
- Interview filters (all/mine/upcoming/university) preserved; upcoming pushed to SQL.
- Pagination preserves sort order (`scheduled_at desc`, `id desc`).
- No service-role on ordinary interview list; Assessment code probe remains Create-tab only.
- Cross-institution: all queries retain `.eq("institution_id", …)`.

---

## Preview / CI

- Preview automated login: still **BLOCKED** (unchanged from Phase 2; local QA measurement used).
- CI trio on #339: merge-skew vs `main`; not modified here; local related unit tests PASS.

---

## Remaining blockers / next

1. Optional authorized indexes above.
2. Further Assessment win: paginate Assigned/Results hydrate if attempt volume grows.
3. Preview automated login still blocked (local evidence used).
4. Do not merge/undraft/deploy.

---

## CTO recommendation

**Ship as stacked Draft onto PR #344.** Accept Phase 3 for measured Assessment/Interview soft-nav recovery. Keep Production unchanged.
