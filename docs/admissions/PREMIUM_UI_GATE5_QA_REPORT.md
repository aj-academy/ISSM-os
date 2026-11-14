# Premium UI QA Gate 5 — Final acceptance readiness

Date: 2026-11-04  
Worktree: `D:\ISSM ADMISSION\ISSM-os-premium-integration-qa`  
Branch: `integration/admissions-premium-ui-qa`  
PR: https://github.com/aj-academy/ISSM-os/pull/310  
Starting SHA / FINAL SHA (committed): `03527340997c7d69c15fe1283a8a0be7e445b697`  
Uncommitted Gate 5 artifacts: plan scripts, unit contracts, this report (not pushed)  
Latest `origin/main`: `603674c93728719a4681e0b4fabf2eb6c00e2ed6` (Next.js 16.4.3 / #305)  
QA Supabase: `wfjfqrhrvfxhtehipnwv`  
Production Supabase: `ulfpefapjpglqrqbmgxp` — **refused / untouched**

**QA_GATE_5_STATUS: PARTIAL**

Password recovery not re-run. No QA DB writes. No Production changes. No merges/deploys. Prompt 08 not started.

---

## Executive verdict

Application quality for the committed integration head is strong (CI quality PASS; unit baseline 4,114; build/typecheck/lint/secret/migration guards PASS). Final QA acceptance for Officer-vs-Admin, non-empty My Work, and true cross-institution RLS remains **blocked on owner-approved QA fixture/role changes**. Merging any premium PR into `main` **will trigger Production Vercel build** under current ignore-build policy — **release merges BLOCKED** until deploy isolation is configured or intentionally accepted.

---

## Phase evidence summary

### Baseline

| Item | Result |
|------|--------|
| Branch tracking | `integration/admissions-premium-ui-qa` ↔ origin |
| Contains main / Next 16.4.3 | YES |
| Env | QA URL only |
| Secrets | `.env.*.local` gitignored; OS ACL still grants `Authenticated Users:(M)` — tighten locally |
| Four Gate 4 identities | AUTH_ok (Manager also OK); not reset this gate |

### Officer role

| Field | Value |
|-------|-------|
| ROLE_MISMATCH_CONFIRMED | YES |
| Auth user | `df024234-4bb1-4791-b651-06e02b696a0c` |
| Membership | `7d704052-f6b8-479c-8985-35a7b63bede7` |
| Institution | `6131c818-b55b-4ca1-9c48-0d885c32bc8d` |
| CURRENT_QA_ROLE | `ADMISSIONS_ADMIN` |
| CURRENT_AUTHORIZED_ROLE (intended Officer) | `COUNSELLOR` (no `ADMISSIONS_OFFICER` in `ADMISSIONS_STAFF_ROLES`) |
| AUTHORITATIVE_ROLE_SOURCE | `admissions_staff_memberships.role_code` via RPC `update_admissions_staff_membership_role` |
| PROPOSED_QA_FIX | Downgrade that membership `ADMISSIONS_ADMIN` → `COUNSELLOR` |
| AFFECTED_FIELDS | `role_code` only |
| FIX_APPLIED | NO |
| APPROVAL_REQUIRED | YES |

### My Work

| Field | Value |
|-------|-------|
| Current QA tasks / follow-ups | 0 / 0 |
| NON_EMPTY_FIXTURE_PLAN | Marker `GATE5_MYWORK_`; 17 tasks + 3 follow-ups on existing leads |
| Coverage | Manager overdue/today/upcoming/completed; Officer today; orphan; archived-lead (must hide); equal due_at ties; 8 pagination pressure rows; active + overdue + archived follow-ups |
| PAGINATION_TESTS | Unit: list has no `.range()` before in-memory archive filter |
| ARCHIVE_EXCLUSION_TESTS | Unit dual-query contracts + planned `ARCHIVED_LEAD_SHOULD_HIDE` |
| EMPLOYEE_SCOPE_TESTS | Planned after Officer→COUNSELLOR |
| FIXTURE_SCRIPT_PATH | `scripts/qa/gate5-mywork-fixtures.plan.mjs` |
| CLEANUP_SCRIPT_PATH | same `--cleanup` |
| QA_FIXTURES_INSERTED | NONE |
| APPROVAL_REQUIRED | YES |

### Multi-institution

| Field | Value |
|-------|-------|
| EXISTING_QA_INSTITUTIONS | **1** — ISSM `6131c818-…` |
| FIXTURE_REQUIREMENTS | Institution B + membership + synthetic rows (separate approval) |
| POSITIVE/NEGATIVE TESTS | Designed in `PREMIUM_UI_GATE5_MULTI_INSTITUTION_SECURITY.md` |
| RLS_RESULTS | NOT TESTED (no second institution) |
| ADDITIONAL_APPROVAL_REQUIRED | YES |

### Metrics / functional

| Area | Status |
|------|--------|
| COMMAND_CENTER | Loads; stock vs period contracts documented |
| METRIC_ACCURACY | Partial — 4 active leads, 4 SUBMITTED apps readable; overdue/employee/source depth need fixtures |
| LEAD_DESK / PROFILE / SOURCE | Prior gates OK; deeper Source Intelligence needs attribution fixtures |
| MY_WORK | Empty queue OK post Gate 3 fix; non-empty BLOCKED |
| FILTERS | Prior gates |
| ROLE_BOUNDARIES | Officer≡Admin today — BLOCKED until role fix |

### Performance / a11y

| Item | Status |
|------|--------|
| Prior warm medians | CC ~8.75s · My Work ~6.3s · Lead Desk ~6.9s |
| BOTTLENECKS | Bounded 500-row population fetches; sequential loaders; QA RTT |
| SAFE_OPTIMIZATIONS | None shipped (no cache that could leak institution/staff) |
| ACCESSIBILITY | Manual WCAG remaining (focus, contrast, drawers, live regions, touch targets) |
| RESPONSIVE | Gate 2 shell fix retained |

### Quality (this gate)

| Check | Result |
|-------|--------|
| UNIT baseline | **4114 passed / 495 files** (unit-only; not re-run in full) |
| Gate5 targeted units | **17/17 PASS** |
| TYPECHECK | PASS |
| FULL_LINT | PASS (prior this gate) |
| BUILD | PASS (prior this gate) |
| SECRET_SCAN | PASS |
| MIGRATION_GUARDS | PASS (19) |
| Live integration | Local FAIL (fixture auth drift) — CI #310 quality PASS |
| PLAYWRIGHT | Gate 4 6/6 preserved; not re-run |

### Release / deploy

| Item | Result |
|------|--------|
| AUTO_PRODUCTION_DEPLOY_ON_MAIN_MERGE | **YES** |
| Evidence | `vercel.json` → `ignoreCommand: node scripts/vercel-ignore-build.mjs`; script exits **1 (build)** when `VERCEL_GIT_COMMIT_REF === "main"`; `docs/VERCEL_ENVIRONMENTS.md` Production branch = `main`; single Vercel project |
| PR_310_CI | quality SUCCESS · draft · MERGEABLE |
| PR_DEPENDENCIES | #302/#303 → main; #304/#306/#307 → design-system; #308 → filters; #309 → lead-desk; #310 → main (integration, contains main) |
| PR_MERGE_READINESS | **BLOCKED** (Production deploy cannot be delayed after merge under current config) |
| RECOMMENDED_MERGE_ORDER | After deploy isolation: prefer **#310 only** into main (already integrates premium stack + security patch). Do not also merge overlapping feature drafts without rebase plan. |
| PRODUCTION_READINESS | **NO** |
| PRODUCTION_CHANGES | NONE |

### Blockers

**P0**
1. Main-merge triggers Production Vercel deploy — isolate or accept before any merge.
2. Officer fixture role mismatch blocks Officer-vs-Admin acceptance.
3. Empty My Work fixtures block non-empty queue / overdue / employee-scope acceptance.
4. Single QA institution blocks true cross-institution RLS proof.

**P1**
1. Secrets file OS ACL too broad (`Authenticated Users` Modify).
2. Command Center overdue/source/employee metric depth needs fixtures.
3. Live integration credentials drift locally (CI still green).

**P2**
1. Dual-query underfill risk if LIMIT added before in-memory archive filter.
2. Manual WCAG checklist remaining.
3. Warm route latency still multi-second on QA.

---

## Exact owner approval package

**Target:** QA project `wfjfqrhrvfxhtehipnwv` only. Production `ulfpefapjpglqrqbmgxp` refused by scripts.

### 1) Officer role correction

- Record: `admissions_staff_memberships.id = 7d704052-f6b8-479c-8985-35a7b63bede7`
- User: `df024234-4bb1-4791-b651-06e02b696a0c`
- Change: `role_code` `ADMISSIONS_ADMIN` → `COUNSELLOR`
- Actor: QA GSA via RPC `update_admissions_staff_membership_role`
- Risk: Downgrade only; Admin user retains Admin (last-admin safe)
- Rollback: same RPC with `p_role_code: ADMISSIONS_ADMIN`

```bash
CONFIRM_QA_OFFICER_ROLE_FIX=YES node --use-system-ca scripts/qa/gate5-officer-role-correction.plan.mjs --execute
```

### 2) My Work fixtures

- Institution: `6131c818-b55b-4ca1-9c48-0d885c32bc8d`
- Leads reused: active `dfaf30d8-…`, `cc9ded5f-…`; archived `0b4d7340-…`
- Assignees: Manager `ffde43c1-…`, Officer `df024234-…`
- Inserts: 17 CRM tasks + 3 follow-ups, titles/summaries prefixed `GATE5_MYWORK_`
- No email/WhatsApp; no student PII edits beyond task/follow-up rows
- Rollback/cleanup:

```bash
CONFIRM_QA_MYWORK_FIXTURES=YES node --use-system-ca scripts/qa/gate5-mywork-fixtures.plan.mjs --execute
CONFIRM_QA_MYWORK_FIXTURES_CLEANUP=YES node --use-system-ca scripts/qa/gate5-mywork-fixtures.plan.mjs --cleanup
```

### 3) Cross-institution

**Not authorized by the commands above.** Requires separate approval to create Institution B (+ one COUNSELLOR/Manager + `GATE5_XINST_` synthetic rows). See `PREMIUM_UI_GATE5_MULTI_INSTITUTION_SECURITY.md`.

### 4) Deploy isolation (before any main merge)

Options (owner chooses; **do not** implement without approval):
- Temporarily make ignore-build skip `main` (blocks Production — high risk operationally), or
- Use a protected release branch / separate Production project, or
- Explicitly accept Production deploy on merge of #310 only after QA sign-off.

No approval is implied by this report.
