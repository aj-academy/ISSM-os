# Production Lead Desk reliability hotfix - 2026-12-01

Status: candidate for independent review. **Production recovery is not verified. No Production database mutation was performed.**

## Evidence and root cause

Production deployment metadata reports successful deployment 8187383259 at SHA `90db8591416a41797e2ff43c5e382150992025d4` (PR #381). Its deployed URL is https://issm-gziyehgg6-ajacademys-projects.vercel.app. Main was fetched before branching.

Read-only Supabase logs, **2026-12-01 05:00-09:00 UTC** (10:30-14:30 IST):

- Authenticated `/rest/v1/admission_leads`: 103 HTTP 500 responses, upstream median 8,045 ms / p95 8,261.7 ms.
- 300 authenticated HTTP 200 responses: upstream median 536 ms / p95 6,992.65 ms. These include different lead queries, not only the incident page.
- PostgreSQL: 138 SQLSTATE 57014 errors, 104 referencing admission_leads.
- Both authenticated and authenticator roles have an 8-second statement timeout.
- Snapshot: no blocked sessions; estimated live leads 969, dead tuples 9. This snapshot cannot exclude earlier CPU/connection saturation. No CPU/disk time series was obtained.

The timeout banner is generated only for SQLSTATE 57014 or explicit statement-timeout cancellation in `throwLeadListReadError`. Generic connection timeout has a different message.

PR #381 included commit `eebd85ac`, setting `useServiceList = false`. Thus ordinary lead reads execute against Production's per-row RLS helper. Production SELECT policy is:
```sql
institution_id = current_app_user_institution_id()
AND admissions_lead_row_visible(assigned_to_user_id)
```
The helper checks reader and manager permissions for each candidate row. QA instead has statement-level institution, reader, manager and identity InitPlans. The four relevant helper definitions match between Production and QA; policy definitions do not. This is an evidenced regression and parity gap. Recovery for the affected REAL-scope actor remains a deployment acceptance gate.

A second proven defect: the client returned before starting KPI bootstrap whenever SSR list loading failed. This accounts for unavailable KPI cards even when the metadata path could succeed. The fix allows metadata to run independently and passes `skipTotal` so metadata cannot retry the failed list through its count window.

## Existing releases reviewed

- #369, merged: waterfall reduction, RPC, debounce, projections. Its reported 10k QA page was still ~9 seconds. Do not confuse those results with #381's SQL-only numbers.
- #381, merged: stable sorting/keyset support, scale harness, authenticated list switch. Harness stage C/D uses authenticated role with synthetic authorization settings; earlier workload runner connects as postgres without role switch. Neither proves the exact deployed Production authorization path.
- #342, merged: assigned-only counsellor visibility and reassignment. Preserved.
- #387, merged: password recovery. Untouched.
- #388, open during inspection: admin-only unassigned visibility and set-based imports. Neither merged nor executed; reset scripts never run. Candidate migration checks both helper and policy fingerprints and stops if this release changes them.
- #389, open during inspection: restores service-role listing. Not cherry-picked: this hotfix retains authenticated RLS and addresses its policy overhead.
- Last-48-hour main history reviewed: #378, #377, #384, #387, #381, dashboard changes, loader/filter restores and uploader attribution. No unrelated changes reverted.

## Migration parity and exact correction

Production ledger contains `20261118180000_prod_admissions_leads_select_rls_initplan` at version `20261118182413`, but the live SELECT policy no longer has its InitPlans. Ledger presence is not effective policy parity.

`20261130121000_admission_leads_rls_initplan_counsellor_scope.sql` exists on current main but was not found installed in Production. **Do not blindly apply it**: its helper has an ELSE true path differing from the live helper, its scope subquery remains correlated, and its proposed index duplicates an existing useful index.

New migration:
`supabase/migrations/20261201102955_admission_leads_select_initplan_reliability.sql`.

It only changes the SELECT policy, inlining the live helper's exact CASE (including NULL behavior), with scalar subqueries around row-independent functions. It does not change the helper, operational_scope_visible, write policies, grants, indexes, RLS enablement, institution/campus rules, or REAL/TEST semantics. No service-role fallback is introduced.

Production has 33 valid/ready lead indexes, QA 32. All 32 QA definitions match Production exactly; Production additionally has `admission_leads_inst_created_by_created_idx`. Index parity was not the cause. No new index is proposed. The queue-count RPC exists in Production, is SECURITY INVOKER, and checks caller/institution/role parameters. The application currently prefers its existing service-role indexed-head KPI path when configured; this PR does not expand that path.

## Bounded validation

Production used EXPLAIN only, never EXPLAIN ANALYZE. Authenticated plan: existing `admission_leads_institution_active_idx`, incremental sort, per-row `admissions_lead_row_visible` and `operational_scope_visible`.

QA: existing dataset (~8,729 estimated rows), real existing Admissions Admin TEST identity claims, `SET LOCAL ROLE authenticated`, full application column projection, All / November 2 through December 1 in Asia/Kolkata, 50-row window. Before policy reproduced Production inside a bounded transaction; candidate tested in the same transaction; all policy changes rolled back. Five sequential samples per policy:

| SQL execution metric | Before | Candidate |
| --- | ---: | ---: |
| p50 | 223.923 ms | 26.910 ms |
| p95 | 234.557 ms | 27.331 ms |
| p99 | 235.251 ms | 27.368 ms |
| Mean shared buffer hits | 3,285 | 654 |
| Returned rows per run | 50 | 50 |
| Errors | 0 | 0 |

Small, warm SQL sample; not an application/browser SLA or a 200k/5m capacity result. Candidate plan retains the existing index and scope filter and evaluates reader/manager/identity via InitPlans.

QA authorization comparison used 40 sampled lead IDs and compared actual authenticated SELECT results with the original helper + institution + operational-scope predicates. Admin, Manager, Counsellor and no-identity contexts: zero mismatches. This is bounded regression evidence, not exhaustive reassignment or campus coverage.

Production browser smoke used the locally configured developer identity only after verifying an active matching Production Admissions Admin. Successful login, but identity is TEST scope; original All/Last 30 Days returned **zero authorized rows**. Page navigation 6,143 ms; desk-page HTTP 200, 1,064 ms, 90-byte JSON, zero rows. Request reference: `bom1::hnd1::klt2s-1796120960391-ae0c473f17af`. **This does not establish REAL-scope recovery.** No credentials, cookies, or lead records were saved.

QA preview browser verification was blocked by preview protection/login availability before submitting credentials. Local guarded QA startup found an older server holding the same worktree lock at port 3099; it was not killed. Therefore no authenticated candidate browser benchmark or concurrent staff/import acceptance claim is made.

Dates regression confirms Last 30 Days is 2026-11-01T18:30:00.000Z through 2026-12-01T18:29:59.999Z (02/11/26-01/12/26 locally).

## Observability and request behavior

desk-page emits private/no-store responses, a generated X-Request-ID, aggregate Server-Timing, and a safe support reference on unexpected errors. Failure logs include deployment SHA, route, category, total duration and SQLSTATE/statement-timeout classification, without request input or upstream error text. Existing service logging supplies database page/hydration timing. Authentication, membership and rendering timing are not separately measured in this patch.

No timeout increased, no automatic retry added. Known database budget: 8 seconds. Browser/Next/Vercel timeout budgets were not changed or fully measured. Avoid retries until the policy correction is deployed and measured.

Suggested operational alerts (configure in existing monitoring, not installed by this PR): any repeated 57014 over 5 minutes; Lead Desk p95 >3 seconds for 5 minutes; database connections or CPU >80% sustained 5 minutes; lock wait >2 seconds. These thresholds are proposed, not claimed active.

Supabase region verified ap-northeast-1. Vercel config hnd1; actual Production request reference confirms hnd1 function routing. No infrastructure relocation, compute upgrade, auth setting, SMTP, password reset, or Production data write.

## Manual release gate and deployment order

1. Independent review and required quality CI must pass. Recheck latest main and PR #388/#389 status.
2. Obtain separate explicit owner approval for **only the new migration**. This task does not authorize Production application of SQL.
3. Snapshot current SELECT policy and helper definition. New migration fingerprints must match. A mismatch requires semantic re-review, not removal of the guard.
4. Use a reviewed single-migration transaction (not a full pending migration chain); lock_timeout 2s, statement_timeout 10s. ALTER POLICY takes a brief table lock; lock contention aborts rather than waits indefinitely. No index build or data scan occurs in the migration.
5. Verify SELECT policy now has scalar subqueries and unchanged CASE; verify scope and write policies unchanged. No PostgREST schema-cache reload is needed for an RLS-policy-only change.
6. Owner manually merges the application PR. No automatic merge is enabled.
7. After deployment, perform one bounded authenticated **REAL-scope** Admin smoke: All, Last 30 Days, actual rows render, independent KPIs, search, next/previous page, and counsellor/tenant/scope denial checks. Capture p50/p95 only from a defined representative workload. Review 57014 rate; do not use /api/health as acceptance.

Owner approval wording: ?Approve applying only 20261201102955_admission_leads_select_initplan_reliability.sql to Production ulfpefapjpglqrqbmgxp in a single transaction with its fingerprint guards and lock/statement limits, after independent review.? Approval has **not** been requested as a substitute for implementation and has **not** been granted.

Do not bulk-apply historical migrations, apply #388, run admissions resets, seed Production, or switch ordinary list reads to privileged service-role access.

## Rollback

Application: revert this PR or redeploy the prior application SHA. This restores the old KPI coupling/diagnostics behavior; it does not undo an independently approved policy change.

Database, only after explicit approval and after checking no subsequent policy changes:
```sql
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER POLICY admission_leads_select_reader ON public.admission_leads
TO authenticated USING (
  institution_id = public.current_app_user_institution_id()
  AND public.admissions_lead_row_visible(assigned_to_user_id)
);
COMMIT;
```
This restores the inspected Production policy and may restore the performance problem. It changes no data.

## Remaining acceptance limits

No corrected Production deployment or REAL-scope browser verification; no authenticated candidate API p50/p95; search/KPI/dashboard p95 not measured; no concurrent-user or 1,000-row import workload; no 200k/1m/5m capacity claim. CPU, disk, Fluid Compute and cold-start series unavailable. Application-wide benefit is limited to shared admission_leads SELECT policy; unrelated modules were not speculatively rewritten.

The workspace dependency repair changed only ignored node_modules, not manifests or lockfile. An older dev process held native binaries, producing npm cleanup warnings; it was left running. CI uses npm ci from the repository lockfile.
