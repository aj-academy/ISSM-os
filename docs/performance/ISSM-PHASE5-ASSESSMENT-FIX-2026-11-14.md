# ISSM OS — Phase 5: Focused Assessment Complete-Data Fix

**Date:** 2026-11-14  
**Worktree / branch:** `ISSM-os-performance-integration-qa` / `perf/issm-performance-integration-phase4-20261113`  
**Baseline:** Phase 4C Assessment correct-data p50 **9092 ms** / p95 **11350 ms**  
**Evidence:** `docs/performance/evidence/perf-phase4c-phase5-final-desktop-assess.json` (n=10)

## Root cause

Deferred `loadAssessmentCenterAttemptsAction` paid a **second full auth/server-action tax** after RSC catalog paint. QA has only **8** `admission_met_attempts` rows (~350–500 ms service-role query). The ~6–7 s gap after useful content was not attempt volume — it was the deferred action lifecycle (session + membership + queries) stacked after soft-nav.

## Fix (single high-impact change)

1. Load slim catalog + attempt snapshots + question marks **on the Assessment RSC path** (shared request-memoized auth/client).
2. Keep **applicant/programme label hydrate** off RSC; merge via `loadAssessmentCenterApplicationsAction` after paint (Assigned/Results stay pending until names arrive).
3. Retain parallel chunked hydrate helper for larger orgs; deferred full-attempts action remains available if `deferAttempts` is re-enabled later.

Accurate Overview KPIs, Library counts, marks, and attempt scores arrive with the page RSC. Placeholders are not shown as final Assigned labels.

## Results (desktop, isolated n=10, same harness boundaries)

| Metric | Before (4C n=20) | After (Phase 5 n=10) |
|---|---:|---:|
| Correct-data p50 | 9092 ms | **2741 ms** |
| Correct-data p95 | 11350 ms | **3908 ms** |
| Useful-content p50 | 2476 ms | 2726 ms |
| Soft-nav rscLike p50 | 5 | 4 |

Complete-data p50 is under the 3 s goal. Useful content rose slightly because attempts/marks share the RSC flight (expected tradeoff).

## Database requests (complete KPI path)

| | Before | After |
|---|---|---|
| For correct Overview KPIs | RSC catalog + **separate** server action (tests + attempts + questions + hydrate) | **One** RSC wave: tests + attempts + questions (parallel) |
| Applicant labels | Inside that deferred action (sequential chunks) | One follow-up action after paint |

Direct QA timing (`scripts/qa/perf-phase5-assess-query-timing.mjs`): 8 attempts total; attempts/questions/tests each ~0.3–0.5 s — confirms volume was never the 9 s driver.

## Safety

- No schema / RLS / migration / Production changes.
- Institution-scoped queries retained.
- No remote push.

## Scoreboard

```
PHASE5_STATUS: PASS
EXACT_ROOT_CAUSE: Deferred attempt server action paid a second auth tax; QA attempt volume is tiny (8 rows)
SLOWEST_QUERY_OR_OPERATION: Post-RSC loadAssessmentCenterAttemptsAction (auth + queries), not SQL row volume
DATABASE_REQUESTS_BEFORE: RSC(1 catalog) + action(tests+attempts+questions+hydrate)
DATABASE_REQUESTS_AFTER: RSC(tests+attempts+questions parallel) + optional label hydrate action
ASSESSMENT_CORRECT_P50_BEFORE: 9092 ms
ASSESSMENT_CORRECT_P50_AFTER: 2741 ms
ASSESSMENT_CORRECT_P95_BEFORE: 11350 ms
ASSESSMENT_CORRECT_P95_AFTER: 3908 ms
ASSESSMENT_USEFUL_P50_AFTER: 2726 ms
DATA_CORRECTNESS: PRESERVED (accurate KPIs/scores on RSC; labels pending until hydrate)
CROSS_INSTITUTION_SECURITY: institution_id filters retained; no RLS changes
FILES_CHANGED: met-tests.ts, admissions-assessment-center.ts, assessment-center-workspace.tsx, assessments/page.tsx, assessment-center-perf.test.ts, phase5 scripts/docs/evidence
TARGETED_TESTS: admissions.assessment-center-perf.test.ts PASS
PRODUCTION_BUILD: PASS
DATABASE_MIGRATION_REQUIRED: NO (optional later: aggregate RPC/indexes if Production attempt volume grows)
LOCAL_COMMIT: pending on this tip
REMOTE_PUSH: NO
PRODUCTION_CHANGES: NONE
REMAINING_BLOCKERS: Preview SSO / stack rebase unchanged; useful still >1s (RTT-bound)
EXACT_NEXT_ACTION: Local commit only; push only after Preview QA host verification + explicit authorization
```
