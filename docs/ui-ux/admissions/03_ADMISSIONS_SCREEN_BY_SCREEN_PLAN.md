# ISSM Admissions — Screen-by-Screen Plan

| Field | Value |
|---|---|
| Companion | `01_ADMISSIONS_PREMIUM_UI_AUDIT.md` |
| Scope | Frontend visual/UX only |
| Implementation | Not started |

Legend: **Current → Target** premium scores (1–10).

---

## 1. Login

| | |
|---|---|
| Current → Target | 7.0 → 8.0 |
| Problems | Functional branded card; limited atmosphere vs premium SaaS login; fine for ERP. |
| Recommendations | Keep structure; tighten spacing/typography consistency with Admissions shell; ensure error states are calm and clear. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 2. Dashboard / Command Center

| | |
|---|---|
| Current → Target | 7.0 → 8.5 |
| Problems | Multiple header CTAs; KPI overload on Admin/Manager; can feel card-collection; role variants good but presentation flat. |
| Recommendations | One primary CTA by role; elevate Today/Overdue; demote secondary KPIs; tighten funnel visual; keep links to real queues. |
| Priority | UI-P1 |
| Frontend only | YES |

---

## 3. Lead Command Desk

| | |
|---|---|
| Current → Target | 7.5 → 8.5 |
| Problems | Strong queues/filters; mixed create-form Card chrome; table lacks sticky header/premium row affordances. |
| Recommendations | Keep density; migrate create form to SectionCard; sticky headers; clearer primary New Lead; active filter summary. |
| Priority | UI-P1 |
| Frontend only | YES |

---

## 4. Lead Workspace Drawer

| | |
|---|---|
| Current → Target | 7.0 → 8.5 |
| Problems | Good tabs/identity; scroll burden; no sticky footer for next action. |
| Recommendations | Sticky next-action footer; compress overview meta; quieter attribution notes. |
| Priority | UI-P1 |
| Frontend only | YES |

---

## 5–7. Lead Overview / Journey / Communication

| Screen | Current → Target | Priority | Notes |
|---|---|---|---|
| Overview | 7.0 → 8.0 | UI-P2 | Hierarchy already OK |
| Journey | 6.5 → 8.0 | UI-P2 | Timeline density + event label polish |
| Communication | 6.0 → 7.5 | UI-P2 | Empty/deferred provider framing copy |

Frontend only: YES. Provider wiring: DEFER / SEPARATE.

---

## 8. Follow-ups / My Work

| | |
|---|---|
| Current → Target | 7.0 → 8.0 |
| Problems | Operationally strong; page chrome less branded than Lead Desk; bucket semantics need continued clarity (Open Tasks honesty already improved). |
| Recommendations | Adopt AdmissionsPageHeader consistently; emphasize overdue visually; keep quick complete/reschedule actions. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 9. Calls / Activities

| | |
|---|---|
| Current → Target | 6.5 → 8.0 |
| Problems | Functional list; less “command desk” polish. |
| Recommendations | Align table/filter chrome with Lead Desk; clear Log Call primary when relevant. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 10. Applications List

| | |
|---|---|
| Current → Target | 6.0 → 8.0 |
| Problems | Missing AdmissionsPageHeader; Card-based errors/create; weaker first impression than Lead Desk. |
| Recommendations | Full chrome migration; show Current Stage / Next Action columns prominently (already partially present via presentation helpers); one primary New Application. |
| Priority | UI-P1 |
| Frontend only | YES |

---

## 11–12. Application Workspace + Lifecycle Progress

| | |
|---|---|
| Current → Target | 8.0 → 9.0 |
| Problems | Best screen; stage panels still visually uneven; header meta can feel crowded. |
| Recommendations | Polish panel internals to SectionCard; keep Next Action primary; optional breadcrumb; stepper scroll affordance. |
| Priority | UI-P2 (panels UI-P1 if demo-critical) |
| Frontend only | YES |

---

## 13. Documents

| | |
|---|---|
| Current → Target | 6.5 → 8.0 |
| Problems | Card UI; progress display good conceptually. |
| Recommendations | SectionCard checklist; clearer 0/2 · 2/2 VERIFIED hierarchy; verify/reject action hierarchy. |
| Priority | UI-P1 |
| Frontend only | YES |

---

## 14–17. Eligibility / Assessment / Interviews / Selection

| Screen | Current → Target | Priority |
|---|---|---|
| Eligibility | 6.5 → 8.0 | UI-P2 |
| Assessment | 6.5 → 8.0 | UI-P2 |
| Interviews | 6.5 → 8.0 | UI-P2 |
| Selection | 6.5 → 8.0 | UI-P2 |

**Shared recommendations:** Align panels to design system; decision forms with clear primary; empty “not required” states already conceptual — make visually quieter.

Frontend only: YES.

---

## 18. Offers

| | |
|---|---|
| Current → Target | 6.5 → 8.0 |
| Problems | Functional statuses; letter/print secondary paths. |
| Recommendations | Status clarity; Issue Offer primary hierarchy; keep email-deferred messaging honest. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 19–20. Confirmation / Handover

| Screen | Current → Target | Priority |
|---|---|---|
| Confirmation | 7.0 → 8.5 | UI-P2 |
| Handover | 7.0 → 8.5 | UI-P1 (demo climax) |

**Recommendations:** Celebrate success states visually (without kitsch); show blockers before confirm; handover success: Student Created / Handover Completed / Enrollment Active as clear checklist.

Frontend only: YES.

---

## 21. Reports

| | |
|---|---|
| Current → Target | 6.0 → 8.0 |
| Problems | 14 pill buttons; export-forward; table-centric. |
| Recommendations | Group reports (Funnel/CRM/Selection/Offers/Confirmed); default Funnel; demote export to secondary; keep filters; optional simple bar visuals **only if frontend-only SVG/CSS** — no new analytics backend. |
| Priority | UI-P1 |
| Frontend only | YES |
| Backend | NO — defer advanced chart engine |

---

## 22. Team

| | |
|---|---|
| Current → Target | 5.5 → 7.5 |
| Problems | Admin Card aesthetic. |
| Recommendations | PageHeader + SectionCard + DataTable; quieter assign forms. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 23. Settings

| | |
|---|---|
| Current → Target | 5.5 → 7.5 |
| Problems | Dense masters UI; Card stacks. |
| Recommendations | Clear section IA (Cycles → Intakes → Offerings); design-system chrome; do not simplify backend rules. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## 24. Imports

| | |
|---|---|
| Current → Target | 6.5 → 8.0 |
| Priority | UI-P2 |
| Recommendations | Align batch list/detail with DataTable + Empty/Error standards. |
| Frontend only | YES |

---

## 25–26. Integrations / Automation

| | |
|---|---|
| Current → Target | 5.5 → 7.0 |
| Problems | Deferred providers → sparse/incomplete feel. |
| Recommendations | Premium empty states explaining deferred providers + what works today; do not fake live channels. |
| Priority | UI-P2 (demo: avoid or frame) |
| Frontend only | YES |
| Backend / providers | DEFER |

---

## 27–29. Error / Empty / Loading

| State | Current → Target | Priority | Recommendations |
|---|---|---|---|
| Error | 6.0 → 8.0 | UI-P1 | Unify ErrorState + Retry |
| Empty | 7.0 → 8.5 | UI-P2 | Ensure all lists use primitive |
| Loading | 4.0 → 8.0 | UI-P1 | Route skeletons |

Frontend only: YES.

---

## 30. Drawers / Dialogs / Menus

| | |
|---|---|
| Current → Target | 6.5 → 8.0 |
| Problems | Menus historically clipped (addressed); drawer lacks sticky footer. |
| Recommendations | Portal menus; sticky drawer actions; modal confirm hierarchy. |
| Priority | UI-P2 |
| Frontend only | YES |

---

## Queues (Documents / Eligibility / Assessment)

Treat as Applications-adjacent operational lists:

| Current → Target | 6.5 → 8.0 |
| Priority | UI-P2 |
| Align FilterBar + DataTable + role empty copy |

---

## Priority Rollup by Screen

| Priority | Screens |
|---|---|
| UI-P1 | Dashboard, Lead Desk, Lead Drawer, Applications List, Documents panel, Handover success presentation, Reports chrome, Loading, Error unify |
| UI-P2 | Most stage panels, Work/Calls, Team/Settings/Imports, Integrations/Automation empties, Login polish, tables sticky/hover |
| UI-P3 | Breadcrumbs, optional CSS charts, typography brand font decision OS-wide |
| UI-P0 | None identified |
