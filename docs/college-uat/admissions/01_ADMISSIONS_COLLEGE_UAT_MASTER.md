# ISSM College OS — Admissions College UAT Master

| Field | Value |
|---|---|
| Project | ISSM College OS |
| Module | Admissions |
| Document | College UAT Master |
| Canonical main (package basis) | `4253626daf6ab8e5feb92b224d0d9792c20dfe4e` |
| Admissions status | **FROZEN FOR COLLEGE UAT** |
| Audience | College UAT participants, ISSM implementation team, project owner |

---

## 1. Document Purpose

This master document governs College User Acceptance Testing (UAT) for the Admissions module. It defines scope, roles, severity, acceptance criteria, issue handling, and sign-off rules so that demonstration, testing, and production-readiness decisions are consistent and auditable.

This is a **documentation / UAT process** package. It does not change application behaviour.

---

## 2. Project Information

| Item | Detail |
|---|---|
| Product | ISSM College OS |
| Module under test | Admissions |
| Related modules (handover only) | Academics (student / enrollment after confirmation) |
| Development phases completed | Phase 1 → 5D + Final UAT Hardening (merged) |
| Internal verification | Five UAT roles authenticated; live QA at 1366×768 and 1440×900; critical backend/UX defects = 0 |

---

## 3. Module Scope

Admissions manages the **complete admission lifecycle**, not only lead tracking:

**Lead / Enquiry → Counselling / Follow-up → Qualification → Applicant → Application → Documents → Eligibility → Assessment / MET → Interviews → Selection → Offer → Offer Response → Admission Confirmation → Student Creation → Academics Handover → Academic Enrollment**

### Canonical identity principles (must not be simplified)

| Principle | Meaning |
|---|---|
| Applicant ≠ Application | One Applicant may have multiple Applications |
| Application ≠ Student | Student is created only after confirmed admission |
| Handover target | Confirmed admission hands into **canonical Academic entities** (`student_profiles`, academic enrolment). Admissions does **not** maintain a separate long-term student system |

---

## 4. UAT Objectives

1. Validate that college staff can operate the approved Admissions workflow end-to-end.
2. Confirm role-appropriate access for Admin, Manager, Counsellor, Application Reviewer, and Panel Member.
3. Confirm institution isolation and denial of unauthorized actions.
4. Record defects, configuration gaps, training needs, and change requests separately.
5. Obtain formal UAT sign-off (or conditional acceptance / rejection with retest).
6. Inform production-readiness preparation (environment, accounts, configuration, deferred providers).

---

## 5. Environment

| Statement | Detail |
|---|---|
| Current UAT environment | Controlled **pre-production** environment used for internal verification and college UAT |
| Data policy | Prefer **synthetic / demo data**. No real applicant PII unless the college / project owner has **explicitly approved** use of that environment for such data |
| Environment separation | Before real college operations, **DEV / UAT-STAGING / PRODUCTION** separation must be reviewed and finalized |
| Shared topology warning | The current shared pre-production topology must **not** automatically be treated as the final real-data production topology |
| Credentials | UAT identities are provisioned outside this package. **No passwords or secrets are included in this documentation** |

---

## 6. User Roles (UAT focus)

| Role code | Display (UI) | Primary UAT responsibility |
|---|---|---|
| `ADMISSIONS_ADMIN` | Admissions Admin / Admissions Officer (login label) | Setup, full process oversight, selection/offer/confirmation |
| `ADMISSIONS_MANAGER` | Admissions Manager | Team pipeline, CRM ops, selection/offer/confirmation, reports |
| `COUNSELLOR` | Counsellor | Lead Command Desk, follow-ups, calls, qualification, application context |
| `APPLICATION_REVIEWER` | Application Reviewer | Documents queue, eligibility, application review |
| `PANEL_MEMBER` | Interview Panel Member | Assigned interviews, evaluation |

Additional staff codes exist in the product (`SELECTION_COORDINATOR`, `MARKETING_USER`, `VENDOR_USER`, `ADMISSIONS_AUDITOR`) but are **not** the primary five UAT identities unless the college specifically requests them.

Module admin (`MODULE_ADMIN` for Admissions) and Global Super Admin retain elevated team/admin capabilities as implemented.

---

## 7. Preconditions

Before executing UAT:

1. Canonical main includes Final UAT Hardening (at or after `4253626…`).
2. Admissions remains **frozen** (no feature changes during the UAT window unless a P0 emergency is formally approved).
3. Controlled UAT accounts for the five roles are available and active.
4. Institution, programme/offering, cycle/intake, and minimal synthetic leads/applications exist.
5. Document requirements / eligibility / assessment / interview configuration exist as needed for the demo path (or stages marked NOT REQUIRED / CONFIGURATION DEPENDENT).
6. Issue register and test-case CSVs are ready for recording results.
7. Participants understand: **UAT failure ≠ every future feature request**.

---

## 8. UAT Scope

In scope (implemented surfaces):

- Authentication / session for Admissions login (`/admissions/login`)
- Command Center (`/admissions/dashboard`)
- Lead CRM: Lead Command Desk, lead workspace, follow-ups / My Work, calls / activities
- Applications list and application journey (stages, next action, blockers, history)
- Documents / Eligibility / Assessment queues
- Interviews and panel evaluation
- Selection, Offers, Confirmed Admissions / Handover
- Reports and CSV/XLSX export (role-scoped as implemented)
- Team Access / Admissions Setup / Admin hub (where role permits)
- Role navigation restrictions and unauthorized-route behaviour
- Responsive behaviour at **1366×768** and **1440×900**
- Empty / loading / visible error states for critical desks

---

## 9. Out-of-Scope / Deferred Items

Mark as **DEFERRED** (not UAT failures unless explicitly contracted as in-scope):

| Item | Status |
|---|---|
| Live Email / Resend outbound | DEFERRED — college / provider input required |
| WhatsApp Cloud API live send | DEFERRED |
| Meta Lead Ads live verified connection | DEFERRED |
| Google Ads Lead Forms live verified connection | DEFERRED |
| Google Sheets live verified connection | DEFERRED |
| Hot / Warm / Cold lead temperature UX | FUTURE FEATURE / DEFERRED |
| Lead Score | FUTURE FEATURE / DEFERRED |
| Vendor Portal | FUTURE FEATURE / DEFERRED |
| Trash / Restore | DEFERRED / FUTURE |
| Global Audit console (beyond application History) | DEFERRED / FUTURE |
| Dedicated Selection Queue page (selection is on application journey) | NOT AVAILABLE as separate queue — use Application → Selection |
| Academics / Placements feature changes | OUT OF SCOPE |

Integrations and Automation **screens may exist**; live provider handshakes remain deferred until credentials and college approval are provided.

---

## 10. End-to-End Admissions Flow

| # | Stage | Primary roles | Route / surface (examples) |
|---|---|---|---|
| 1 | Lead / Enquiry | Counsellor, Manager, Admin | `/admissions/leads` |
| 2 | Counselling / Follow-up | Counsellor | `/admissions/work`, lead workspace |
| 3 | Call activity | Counsellor | `/admissions/calls`, lead workspace |
| 4 | Qualification | Counsellor | Lead status → Qualified |
| 5 | Applicant / Application | Counsellor, Manager, Admin | `/admissions/applications` |
| 6 | Documents | Reviewer, Admin, Manager | `/admissions/queues/documents`, application Documents tab |
| 7 | Eligibility | Reviewer, Admin, Manager | `/admissions/queues/eligibility` |
| 8 | Assessment | Admin, Manager (schedule/evaluate per policy) | `/admissions/queues/assessments` — **CONFIGURATION DEPENDENT** |
| 9 | Interviews | Admin/Manager schedule; Panel evaluates | `/admissions/interviews` — **CONFIGURATION DEPENDENT** |
| 10 | Selection | Admin, Manager | Application Selection tab — PENDING / SELECTED / WAITLISTED / REJECTED / HOLD |
| 11 | Offer | Admin, Manager | `/admissions/offers` — DRAFT → ISSUED → ACCEPTED / DECLINED / EXPIRED / WITHDRAWN |
| 12 | Confirmation | Admin, Manager | `/admissions/confirmed` — admission number |
| 13 | Student creation + Academics handover | Admin, Manager | Handover actions on confirmation / application Handover tab |
| 14 | Academic enrollment | Academics (post-handover) | Canonical Academics entities |

---

## 11. Role Responsibilities

| Role | Expected to do | Must not do (unless elevated policy) |
|---|---|---|
| Admin | Setup, CRM, process, selection, offers, confirmation, handover, reports | N/A within Admissions admin scope |
| Manager | CRM, process queues, selection, offers, confirmation, handover, reports | Team Access is module-admin gated; do not assume Manager can edit Team unless membership is MODULE_ADMIN |
| Counsellor | Own/assigned leads, follow-ups, calls, qualification, application context | Selection decision, Issue offer, Confirm admission, Team/Settings admin |
| Application Reviewer | Documents verify/reject, eligibility decisions, application review | Lead reassignment / CRM lead ops, Issue offer, Confirm admission |
| Panel Member | Assigned interview evaluation | Issue offer, Confirm admission, Team/Settings, lead CRM management |

Backend / RLS remains authoritative even if a deep link opens a read-only page.

---

## 12. Test Execution Rules

1. Execute from the role-wise packs (`03`) and CSV (`09`).
2. Record **Actual Result** and **Status** for every executed case.
3. Status values only: `NOT TESTED` | `PASS` | `FAIL` | `BLOCKED` | `NOT APPLICABLE`.
4. Prefer synthetic data; never paste credentials into evidence.
5. Screenshots must exclude secrets and real PII unless approved.
6. Do not “fix forward” into production without sign-off.
7. Admissions code remains frozen during UAT unless a formal P0 exception is approved.

---

## 13. Severity Definitions

### P0 — BLOCKER

Critical business process cannot continue, serious security/data integrity issue, or system unusable.  
**Must fix before go-live.**

### P1 — MUST FIX BEFORE GO-LIVE

Important functionality is incorrect or significantly affects college operations; limited workaround may exist.  
**Resolve before production unless formally accepted in writing.**

### P2 — IMPROVEMENT

Usability, presentation, convenience, minor workflow improvement.  
**Can be planned after UAT / before or after go-live depending on priority.**

### FUTURE FEATURE

New functionality or scope expansion not part of the approved Admissions release.  
**Product roadmap — not an automatic UAT FAIL.**

---

## 14. Acceptance Criteria

**READY FOR PRODUCTION PREPARATION** when:

| Criterion | Requirement |
|---|---|
| Open P0 | **0** |
| Open P1 | **0**, OR explicitly accepted in writing by authorized college / project owner |
| Critical workflows | PASS |
| Required roles | PASS |
| Institution / security checks | PASS |
| Demo / UAT session | PASS |
| College acceptance | SIGNED / RECORDED (`05_ADMISSIONS_UAT_SIGNOFF.md`) |

---

## 15. Issue Management Process

1. Log every observation in the Issue Register (`04` / `10`).
2. **College feedback must NOT directly become development work.**
3. Classify first:

| Classification | Meaning |
|---|---|
| BUG | Incorrect behaviour vs approved scope |
| CONFIGURATION | Missing/wrong setup (cycles, requirements, rounds, mappings) |
| TRAINING / USAGE | Operator misunderstanding |
| DATA ISSUE | Bad/incomplete demo or migrated data |
| UX IMPROVEMENT | P2 usability |
| CHANGE REQUEST | Scope change within Admissions |
| FUTURE FEATURE | New capability / deferred integration |

4. Assign severity (P0 / P1 / P2 / FUTURE FEATURE).
5. Triage → fix or defer → retest → close.

Issue statuses: `NEW` | `TRIAGED` | `IN PROGRESS` | `READY FOR RETEST` | `REOPENED` | `CLOSED` | `DEFERRED`.

---

## 16. Exit Criteria

UAT may exit when:

1. Planned critical and role-wise cases are executed (or formally waived as NOT APPLICABLE).
2. P0 = 0; P1 handled per acceptance criteria.
3. Issue register is up to date.
4. Sign-off document is completed with one of: **ACCEPTED** | **ACCEPTED WITH CONDITIONS** | **REJECTED — RETEST REQUIRED**.
5. Deferred items are listed without being mislabelled as failures.

---

## 17. Sign-off Procedure

1. Complete demo (`02`) and role-wise / E2E tests (`03`, `09`).
2. Review open issues (`04`, `10`).
3. Complete Production Readiness checklist review (`06`) as a **pre-go-live** companion (not a substitute for UAT pass).
4. College, ISSM project, and implementation representatives sign `05_ADMISSIONS_UAT_SIGNOFF.md`.
5. Store signed copy with the project record.
6. Only then proceed to production preparation activities.

---

## Related Package Files

| # | File |
|---|---|
| 02 | `02_ADMISSIONS_DEMO_SCRIPT.md` |
| 03 | `03_ADMISSIONS_ROLE_WISE_UAT.md` |
| 04 | `04_ADMISSIONS_UAT_ISSUE_REGISTER.md` |
| 05 | `05_ADMISSIONS_UAT_SIGNOFF.md` |
| 06 | `06_ADMISSIONS_PRODUCTION_READINESS.md` |
| 07 | `07_ADMISSIONS_POST_UAT_ROADMAP.md` |
| 08 | `08_ADMISSIONS_UAT_QUICK_CHECKLIST.md` |
| 09 | `09_ADMISSIONS_UAT_TEST_CASES.csv` |
| 10 | `10_ADMISSIONS_UAT_ISSUE_REGISTER.csv` |
