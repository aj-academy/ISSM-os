# Premium UI QA Gate 2 — Security, Roles, Metrics & Release Readiness

Date: 2026-11-02  
Worktree: `D:\ISSM ADMISSION\ISSM-os-premium-integration-qa`  
Branch: `integration/admissions-premium-ui-qa`  
PR: https://github.com/aj-academy/ISSM-os/pull/310  
QA project: `wfjfqrhrvfxhtehipnwv` (Production `ulfpefapjpglqrqbmgxp` refused)

## Security baseline

| Item | Result |
| --- | --- |
| Latest `origin/main` | `603674c93728719a4681e0b4fabf2eb6c00e2ed6` (#305) |
| Prior integration head | `4d9ab2a337bfba47bf3a1d3733b4ea5242ae5d11` |
| Main merge into integration | `e6d7a9b7` (merge, not rebase) |
| Installed Next.js | **16.4.3** (lockfile + `node_modules`) |
| Conflicts | None material; premium tokens/nav/filters/desk/profile preserved |

## PR #310 CI

- Previous failing head: `4d9ab2a3` (`md:hidden` unit contract)
- Current head: `36ea5a65` (includes main #305 merge `e6d7a9b7` + Gate 2 CI/diagnostics)
- Required `quality` job: **PASS** (run `41496626949`, ~7m58s) — lint, typecheck, unit tests, SQL guards, build, secret scan
- Vercel preview: ignored/canceled by project ignore step (expected)

## QA authentication

| Identity | Auth result | Notes |
| --- | --- | --- |
| `QA_ADMISSIONS_MANAGER` | **PASS** | Confirmed user; only working admissions QA login |
| `QA_GSA` | **BLOCKED** | User exists, confirmed, not banned; `invalid_credentials` |
| `QA_ADMISSIONS_ADMIN` | **BLOCKED** | Same — password drift vs local env vars |
| `QA_ADMISSIONS_OFFICER` | **BLOCKED** | Same |
| `QA_ACADEMICS_ADMIN` | **BLOCKED** | Same (later diagnose); boundary test only proves invalid login |

**Repair required (authorization needed):** QA-only password repair / re-provision for GSA, Admissions Admin, Admissions Officer (and Academics Admin if used for boundaries). Do **not** reset without `CONFIRM_QA_PASSWORD_REPAIR=YES` + owner approval. Never touch Production.

## Role matrix (Manager only — authenticated)

| Capability | Manager | GSA/Admin/Officer |
| --- | --- | --- |
| Login | PASS | BLOCKED (credentials) |
| Dashboard | PASS | BLOCKED |
| Sidebar / mobile nav | PASS | BLOCKED |
| Institution context | PASS (ISSM) | BLOCKED |
| Lead Desk / filters | PASS | BLOCKED |
| Lead Profile / sticky actions | PASS | BLOCKED |
| Source Intelligence labels | PASS (present when rendered) | BLOCKED |
| My Work page chrome + error UX | PASS (explicit Retry) | BLOCKED |
| My Work functional queues | **FAIL** | BLOCKED |
| Reports / Offers authorized | PASS | BLOCKED |
| Academics role-select alone | N/A | Invalid login treated as deny (weak boundary evidence) |

## Metric accuracy (QA DB vs UI)

Authoritative QA counts (service role where permitted):

- `admission_leads` total rows: 10 (6 soft-deleted)
- **Active leads (`deleted_at` IS NULL): 4** → Lead Desk “4 records” / Pipeline Total Leads **4** — **MATCH**
- `admission_applications`: **3** all `SUBMITTED` → Submitted Applications KPI **3** — **MATCH**
- Period Executive KPIs (04 Oct–02 Nov 2026) New Leads **4** aligns with active lead create dates in range
- Staff membership table: service role **42501** — institution membership join for finer employee-scope compares blocked from admin client; UI still institution-scoped correctly for Manager
- Closing/First/Latest source columns: First/Latest via `primary_source_id` / activity history; Closing via `closing_source_id` — schema present; independent UI labels exercised in Gate2 profile test

**METRIC_ACCURACY:** PARTIAL PASS for stock Total Leads + Submitted Applications; employee productivity / overdue follow-ups / conversion denominators not fully re-queried under authenticated RLS for all scopes.

## Filters

Gate2 Playwright: apply / clear / unauthorized query param tampering on Lead Desk — **PASS**. Reports + Offers filter chrome opens while remaining authorized — **PASS**.

## Lead Profile / Source Intelligence / Contact

- Sticky contact bar + mobile bottom nav — PASS
- Call / WhatsApp / Email affordances visible; in-app Send remains gated — PASS (honest UX)
- `tel:` / `wa.me` not treated as delivery proof
- Timeline Load More exercised when present

## My Work

- Page loads; shows **“Unable to load work queue”** + **Retry** (honest failure) — UX PASS
- Functional queue — **FAIL / P1**
- Diagnostic: `admission_lead_followups` / `admission_crm_tasks` return **permission denied (42501)** even for service_role in QA; authenticated Manager path also fails core `getWorkQueue`. Requires authorized QA privilege/RLS repair — not a UI definition change.

## Responsive / screenshots

- Gate1 artifacts retained under `docs/admissions/qa-artifacts/premium-ui-gate/` (gitignored)
- Gate2 additional shots under `docs/admissions/qa-artifacts/premium-ui-gate2/` + `EVIDENCE_MANIFEST.jsonl`
- Viewports covered historically: 320 / 375 / 390 / 430 / 768 / 1024 / 1440
- P1 visual: none newly confirmed beyond prior cutover sticky/nav fixes
- P2: dense mobile card action rows; Dev overlay “Issues” badge is local Next/devtools noise

## Accessibility / performance

- Automated: Gate2 does not claim full WCAG; keyboard/focus not exhaustively re-run this gate → **PARTIAL / not complete**
- Performance (single-run Playwright timings, Manager, local :3015): Command Center ~37s cold login+nav; Lead Desk filters ~40s; Lead Profile ~35s; My Work ~23s — environment-limited, not production SLAs. No fabricated medians across many runs.

## Automated quality (local)

| Gate | Result |
| --- | --- |
| Typecheck | PASS (`tsc --noEmit`, ~7m) |
| Lint | Pending / warning cleaned (unused eslint-disable) |
| Unit (critical cutover set) | PASS 42 |
| SQL writer + blocked migration guards | PASS 19 |
| Bundle secret scan | PASS (AUTH-F10) |
| Gate2 Playwright | PASS 6/6 |
| Build | Run with this gate before push |

## Issues

### P0

- None identified in authenticated Manager UI authorization for Lead Desk / Dashboard.

### P1

1. **QA identity password drift** — GSA / Admissions Admin / Officer (and Academics Admin) cannot authenticate; blocks role matrix.
2. **My Work queue load failure** — core work queue cannot load; follow-up/task tables privilege/RLS issue in QA.
3. **PR #310 `quality` CI red** until CI-contract + main security merge pushed.

### P2

- Mobile Lead Desk action density / wrapping.
- Full WCAG 2.2 AA + multi-run performance baselines incomplete.
- Deeper conversion-denominator matrix across date presets incomplete.

## Merge plan (do not auto-merge)

1. Keep `origin/main` (#305 Next 16.4.3) as base security.
2. Land feature PRs in review order: **#302 → #303 → #304 → #306 → #307 → #308 → #309** (preserve shared CSS; avoid duplicate cutover if #310 already applied).
3. Treat **#310** as integration/cutover + QA fixes only — not a substitute for per-PR review.
4. After #310 CI green: either merge cutover after stack, or cherry-pick cutover commits onto final head.
5. Re-run Manager smoke + My Work after QA DB privilege repair.
6. **No Production deploy** until role matrix + My Work P1 cleared and merge readiness unblocked.

## Verdict

**QA_GATE_2_STATUS: PARTIAL** — security baseline incorporated locally; Manager functional/filter/profile evidence strong; metrics stock KPIs match QA DB; CI + multi-role auth + My Work functional remain blockers for release.
