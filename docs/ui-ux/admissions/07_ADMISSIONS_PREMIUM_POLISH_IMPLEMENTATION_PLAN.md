# ISSM Admissions — Premium Polish Implementation Plan

| Field | Value |
|---|---|
| Status | **PLAN ONLY — DO NOT IMPLEMENT UNTIL APPROVED** |
| Recommended branch | `feature/admissions-premium-ui-polish` |
| Base | latest `main` |
| Scope | Frontend-only visual/UX polish |
| Out of scope | Schema, RLS, lifecycle, roles, providers, Academics, Placements features |

---

## Gate Criteria Before Starting

1. Explicit product approval to reopen Admissions for **UI polish only** (exception to Admissions freeze).  
2. Confirm classification: not a College UAT P0/P1 workflow defect — this is **premium presentation work**.  
3. Branch from main; PR review required; never commit polish directly to main.  
4. Keep College UAT package authoritative for workflow acceptance; this polish is parallel/optional unless management demo demands it.

---

## Recommended Branch

```text
feature/admissions-premium-ui-polish
```

Optional follow-up slices (if PR size grows):

- `feature/admissions-ui-foundation`
- `feature/admissions-ui-dashboard-leads`
- `feature/admissions-ui-application-reports`

Prefer **one controlled branch** with grouped commits matching phases A–G below.

---

## Implementation Groups

### A. Design System Foundation

**Goal:** Make Admissions UI kit the single chrome standard.

**Likely files**

- `src/components/admissions/ui/page-header.tsx`
- `src/components/admissions/ui/section-card.tsx`
- `src/components/admissions/ui/stat-card.tsx`
- `src/components/admissions/ui/status-badge.tsx`
- `src/components/admissions/ui/empty-state.tsx`
- `src/components/admissions/ui/drawer.tsx`
- `src/components/admissions/ui/tabs.tsx`
- `src/components/admissions/ui/lifecycle-stepper.tsx`
- `src/app/globals.css` (Admissions-only token/utility additions if needed)
- `src/app/(protected)/admissions/loading.tsx`
- `src/app/(protected)/admissions/dashboard/loading.tsx`

**Work**

- Strengthen PageHeader typography API  
- ErrorState + Retry slot  
- Drawer footer slot  
- Skeleton loading primitives  
- DataTable sticky header + hover/selected  
- Badge size readability  

**Risk:** LOW–MED (shared primitives — wide visual blast radius)  
**Frontend only:** YES  
**Regression:** All Admissions pages using UI kit  
**Tests:** Existing unit tests for shell/sidebar; add/adjust component tests if present; visual smoke by role  

---

### B. Dashboard

**Likely files**

- `src/components/admissions/command-center.tsx`
- `src/app/(protected)/admissions/dashboard/page.tsx`

**Work**

- Single primary CTA by role  
- Re-prioritize Today/Overdue vs KPI strip  
- Visual quieting of secondary blocks  

**Risk:** LOW  
**Frontend only:** YES  
**Regression:** Role-variant dashboards (Admin/Manager/Counsellor/Reviewer/Panel)  
**Tests:** Command center render/metrics wiring tests if any; manual role QA  

---

### C. Lead CRM

**Likely files**

- `src/components/admissions/leads-workspace.tsx`
- `src/components/admissions/lead-workspace-drawer.tsx`
- `src/components/admissions/lead-detail.tsx`
- `src/components/admissions/crm-work-queue-workspace.tsx`
- `src/components/admissions/calls-workspace.tsx`
- `src/components/admissions/lead-row-more-menu.tsx`

**Work**

- Migrate Card chrome → Admissions primitives  
- Sticky drawer next-action footer  
- Align Work/Calls headers  
- Verify More-menu overflow  

**Risk:** LOW–MED (large client components)  
**Frontend only:** YES  
**Regression:** Lead create, desk open/close, bulk assign UI, follow-up quick actions  
**Tests:** Leads/CRM related unit tests; authenticated Counsellor path  

---

### D. Application Journey

**Likely files**

- `src/components/admissions/applications-workspace.tsx`
- `src/components/admissions/application-detail.tsx`
- `src/components/admissions/application-documents-panel.tsx`
- `src/components/admissions/application-eligibility-panel.tsx`
- `src/components/admissions/application-assessment-panel.tsx`
- `src/components/admissions/application-interview-panel.tsx`
- `src/components/admissions/application-selection-panel.tsx`
- `src/components/admissions/application-offer-panel.tsx`
- `src/components/admissions/application-admission-panel.tsx`
- `src/components/admissions/application-student-handover-panel.tsx`
- `src/components/admissions/ui/application-progress.tsx`

**Work**

- Applications list header/chrome  
- Panel visual alignment  
- Handover success checklist presentation  
- Stepper overflow affordance  
- Header meta declutter  

**Risk:** MED (many panels; easy to break tab sync)  
**Frontend only:** YES  
**Regression:** `?tab=` deep links, next action, blockers, role gates in panels  
**Tests:** Lifecycle derivation unit tests (logic unchanged); E2E smoke Application journey  

---

### E. Reports

**Likely files**

- `src/components/admissions/reports-workspace.tsx`

**Work**

- Grouped report navigation  
- Default Funnel emphasis  
- Demote export/print  
- Empty/error consistency  

**Risk:** LOW  
**Frontend only:** YES  
**Backend:** NO — do not alter reporting services/MIS migrations  
**Regression:** Export query params, role-limited report IDs, print CSS  
**Tests:** Reporting filter URL builders if tested; manual export check  

---

### F. Role-specific & Secondary Screens

**Likely files**

- `src/components/admissions/team-workspace.tsx`
- `src/components/admissions/setup-workspace.tsx`
- `src/components/admissions/lead-imports-workspace.tsx`
- `src/components/admissions/integrations-workspace.tsx`
- `src/components/admissions/automation/**`
- `src/components/admissions/operational-queue-workspace.tsx`
- `src/components/admissions/offers-workspace.tsx`
- `src/components/admissions/confirmed-admissions-workspace.tsx`
- `src/components/admissions/interviews-workspace.tsx`
- `src/components/auth/module-login-page.tsx` (light only)

**Work**

- Chrome migration  
- Deferred-provider premium empties  
- Queue list alignment  

**Risk:** LOW–MED  
**Frontend only:** YES  
**Regression:** Team assign forms, settings status transitions UI, import batch detail  
**Tests:** Targeted unit + Admin/Manager click paths  

---

### G. Final Visual QA

**Work**

- Execute `06_ADMISSIONS_DEMO_VISUAL_CHECKLIST.md`  
- 1366×768 and 1440×900 authenticated pass for 5 roles  
- Lint / typecheck / unit tests / build / bundle secret scan  
- Confirm no backend/migration files in PR  

**Risk:** LOW  
**Exit criteria**

- UI-P0 = 0  
- Agreed UI-P1 demo subset done  
- Premium score subjectively ≥ 8 on Dashboard, Lead Desk, Application Journey  
- College Demo Ready Visually = YES (for management path)

---

## PR Guardrails

| Allowed | Forbidden |
|---|---|
| `src/components/admissions/**` | `supabase/migrations/**` |
| Admissions `loading.tsx` | RLS / policies |
| Limited `globals.css` Admissions shell tweaks | Lifecycle/status machine changes |
| Tests updating UI contracts | Provider credential wiring |
| Docs under `docs/ui-ux/admissions/**` | Academics/Placements redesign |

If a change seems to need backend: **stop**, mark DEFER / SEPARATE PRODUCT DECISION.

---

## Suggested Commit Groups (after approval)

1. `ui(admissions): strengthen shared Admissions UI primitives and loading skeletons`  
2. `ui(admissions): polish command center hierarchy and primary CTAs`  
3. `ui(admissions): polish lead desk, drawer, and CRM work queues`  
4. `ui(admissions): align application list and journey panels`  
5. `ui(admissions): regroup reports discovery chrome`  
6. `ui(admissions): secondary screens empties and chrome consistency`  
7. `test/docs(admissions): visual QA notes / contract tests`

---

## Validation Checklist (every PR slice)

- [ ] `lint`  
- [ ] `typecheck`  
- [ ] unit tests  
- [ ] production build  
- [ ] bundle secret scan  
- [ ] no migration files  
- [ ] role smoke: Admin, Counsellor, Reviewer, Panel (Manager as capacity allows)  
- [ ] 1366 viewport pass on touched screens  

---

## Relationship to Admissions Freeze

| Mode | Guidance |
|---|---|
| College UAT execution | Prefer **no** polish branch churn mid-UAT unless P0/P1 defect |
| Management premium demo | Approve polish branch; merge before demo |
| Post sign-off production prep | Polish may ship if low-risk and reviewed |

---

## NEXT SINGLE ACTION (when approved)

Create branch `feature/admissions-premium-ui-polish` from `main` and implement **Group A (Design System Foundation)** only; open draft PR; stop for review before B–G.
