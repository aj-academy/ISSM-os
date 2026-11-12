# Premium UI QA Gate 3 — Final blockers, security verification & merge readiness

Date: 2026-11-04  
Worktree: `D:\ISSM ADMISSION\ISSM-os-premium-integration-qa`  
Branch: `integration/admissions-premium-ui-qa`  
PR: https://github.com/aj-academy/ISSM-os/pull/310  
QA: `wfjfqrhrvfxhtehipnwv` · Production refused: `ulfpefapjpglqrqbmgxp`

## Phase A — Baseline

| Check | Result |
| --- | --- |
| Starting HEAD | `54ddc31c` |
| `origin/main` | `603674c9` (#305 Next 16.4.3 ancestor) |
| PR #310 CI at start | quality PASS |
| Working tree | clean before Gate 3 edits |
| Next.js installed | 16.4.3 |

## My Work root cause (evidence-based)

### Not the primary failure for authenticated Manager

Earlier Gate 2 noted SQLSTATE `42501` when probing with **service_role**. Repository migrations intentionally `REVOKE ALL` then `GRANT … TO authenticated` only. Service-role denial is expected under that model and is **not** the Manager app path.

Authenticated Manager:

- `SELECT` on `admission_lead_followups` → **OK** (count 0)
- `SELECT` on `admission_crm_tasks` → **OK** (count 0)
- `admission_leads` → **OK** (count 10 / active 4)

### Confirmed application defects

1. **Wrong PostgREST FK hint** in work-queue task embeds: code used `admission_crm_tasks_lead_id_fkey`; migration constraint is `admission_crm_tasks_lead_fkey` → `PGRST200`.
2. **Invalid mixed `.or("lead_id.is.null,admission_leads.deleted_at.is.null")`** → HTTP **400 Bad Request** (empty message). This alone kept My Work on “Unable to load work queue” after the FK fix.

### Fix applied (application-only — no DB write)

File: `src/server/services/admissions/crm-tasks.ts`

- Correct FK hint to `admission_crm_tasks_lead_fkey`.
- Replace broken `.or(...)` with:
  - list: in-memory `isWorkQueueTaskLeadVisible`
  - count: dual queries (orphan `lead_id IS NULL` + active-lead `!inner` + `deleted_at IS NULL`)

Regression tests updated in `admissions.crm-tasks.service.test.ts` and `admissions.lead-delete-archive.test.ts`.

### Functional QA after fix

Production build on `:3015`: My Work loads empty queues honestly (“You're clear for today”, counts 0) — matches QA DB (0 followups, 0 tasks). Screenshot: `docs/admissions/qa-artifacts/premium-ui-gate3/gate3-my-work-1280.png` (gitignored).

**DATABASE_CHANGE_REQUIRED:** NO  
**OWNER_APPROVAL_REQUIRED for My Work fix:** NO  
**OWNER_APPROVAL_REQUIRED for QA password repair:** YES (separate)

## QA authentication

See `docs/admissions/PREMIUM_UI_GATE3_QA_AUTH_RECOVERY.md`.

| Identity | Exists | Confirmed | Login | Recovery |
| --- | --- | --- | --- | --- |
| GSA | YES | YES | invalid_credentials | QA password repair approval |
| Admissions Admin | YES | YES | invalid_credentials | same |
| Admissions Manager | YES | YES | OK | none |
| Admissions Officer | YES | YES | invalid_credentials | same |
| Academics Admin | YES | YES | invalid_credentials | same |

**PASSWORD_RESETS_PERFORMED:** NONE

## Metrics (Manager / QA)

| Metric | UI / expectation | QA DB | Result |
| --- | --- | --- | --- |
| Active leads (stock) | Lead Desk records / pipeline total | 4 (`deleted_at` null) | MATCH |
| All lead rows | — | 10 | context only |
| Submitted applications | KPI | 4 × SUBMITTED | MATCH (dataset drifted from Gate 2’s 3) |
| Follow-ups / tasks | My Work 0 | 0 / 0 | MATCH empty |
| Conversion / funnel / employee productivity | — | Insufficient scoped fixtures + memberships service_role 42501 | PARTIAL / NOT FULLY TESTED |
| First/Latest/Closing Source independence | Profile labels when present | `primary_source_id`/`closing_source_id` mostly unset on fixtures | PARTIAL |

## Performance (production `next start`, Playwright automation)

Command Center warm (n=5, second Gate 3 run): median **8750 ms**, max **9316 ms**.  
My Work after login ~**6.3 s**. Lead Desk warm ~**6.9 s**.

Gate 2 ~35–40 s figures were dominated by **dev-server / cold login automation**, not steady production SSR alone.

Bottlenecks remain: auth + multi-loader SSR + QA network; not fully profiled to individual SQL. No unauthorized DB “optimization” migrations proposed.

## Accessibility

- Automated Gate 3 keyboard tab reaches a focusable control (logged in `A11Y_NOTES.jsonl`).
- Full WCAG 2.2 AA manual matrix: **NOT COMPLETE**.
- Focus/contrast/drawer trapping: **PARTIAL**.

## Quality (local Gate 3)

| Gate | Result |
| --- | --- |
| Typecheck | PASS |
| Lint | PASS |
| Unit (CRM/archive/leads critical) | PASS |
| SQL writer + blocked migration guards | PASS |
| Bundle secret scan | PASS |
| Build | PASS |
| Gate 3 Playwright | 4 passed, 1 skipped (Lead Profile link discovery flaky) |
| Live integration suite | FAIL locally (credential drift) — skipped in CI |

## Merge readiness

Feature PRs still open (several draft). Recommended order remains:

`#302 → #303 → #304 → #306 → #307 → #308 → #309` then cutover/QA from `#310` (do not treat #310 as sole merge vehicle).

**MERGE_READINESS:** CONDITIONAL — My Work app fix ready; multi-role QA still blocked on credentials.  
**PRODUCTION_READINESS:** BLOCKED  
**PRODUCTION_CHANGES:** NONE
