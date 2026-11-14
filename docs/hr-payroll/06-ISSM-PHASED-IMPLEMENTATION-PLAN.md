# ISSM HR / Biometric / Payroll — Phased Implementation Plan

**Status:** Planning only — do not begin implementation automatically  
**Date:** 2026-11-09  

---

## Phase A — Discovery & contract verification

**Goal:** Confirm real biometric topology and ISSM identity fit.

| Item | Detail |
|---|---|
| Work | Complete vendor questionnaire (`07-…`); map campuses/devices; decide connector type |
| Dependencies | College IT + biometric vendor access (read-only discovery) |
| Risks | Assumed brand/protocol; dual systems of record |
| Acceptance | Written vendor contract; campus topology; employee code scheme; sync SLA; owner sign-off that manual attendance is secondary |
| Owner decisions | Primary attendance source; multi-campus vs single; who owns connector hosting |

---

## Phase B — Employee Master + biometric mapping

**Goal:** HR employee records linked to ISSM users/faculty where appropriate.

| Item | Detail |
|---|---|
| Work | `hr_employees`, employment periods, dept/designation masters, biometric ID maps; teaching/non-teaching |
| Dependencies | Phase A code scheme; campus model |
| Risks | Duplicating faculty directory UX; orphan users without employment |
| Acceptance | CRUD with institution/campus isolation; map vendor codes; join/exit enforced; synthetic seed only |
| Owner decisions | Whether faculty_profiles is source, link, or parallel |

---

## Phase C — Biometric sync + attendance reconciliation

**Goal:** Immutable raw events → daily facts + exception queues.

| Item | Detail |
|---|---|
| Work | Connector; raw ingestion; dedupe; IST/normalization; missing punch; sync health dashboard |
| Dependencies | Phases A–B |
| Risks | Clock drift; offline backlog; duplicate imports |
| Acceptance | Idempotent re-import; quarantine rules; dashboards; no payroll coupling yet |
| Owner decisions | Soft vs hard fail on unmapped employees |

---

## Phase D — Leave + holidays + HR approval

**Goal:** HR calendars and leave that feed payable-day logic later.

| Item | Detail |
|---|---|
| Work | Holiday calendars; leave types/requests/approvals; correction approval hierarchy |
| Dependencies | Phase B; partial C |
| Risks | Collision with academic “leave” semantics/naming |
| Acceptance | Clear UX copy; audit trail; leave overrides absence in daily facts |
| Owner decisions | Approval chain (HOD vs HR) |

---

## Phase E — Salary structures + tested payroll engine

**Goal:** Deterministic engine with unit tests; statutory off.

| Item | Detail |
|---|---|
| Work | Effective-dated structures; payable days from **snapshots**; LOP without double count; joiner/leaver proration; OT/adjustments; preview |
| Dependencies | Phases C–D for trustworthy attendance/leave |
| Risks | Copying AJ formulas; untested edge cases |
| Acceptance | Golden unit tests for normal/absent/leave/half-day/mid-month; statutory flags disabled |
| Owner decisions | Component catalogue; rounding rules |

---

## Phase F — Payroll approval, locking, payslips, reports

**Goal:** Maker-checker production workflow without live bank payouts.

| Item | Detail |
|---|---|
| Work | Period lifecycle; lock; payslips private storage; employee access; reports; safe bank export **file** design |
| Dependencies | Phase E |
| Risks | IDOR on payslips; premature payment integration |
| Acceptance | Unauthorized access denied; lock prevents silent recalc; export audited; **no payment initiation** |
| Owner decisions | Who can release payslips; retention |

---

## Phase G — Statutory compliance (after expert verification)

**Goal:** PF/ESI/PT/TDS rule packs when legally validated.

| Item | Detail |
|---|---|
| Work | Effective-dated statutory engines; filings exports as designed with counsel |
| Dependencies | Phase F + legal/payroll expert sign-off |
| Risks | Wrong rates; multi-state PT; retrospective law changes |
| Acceptance | Expert-reviewed fixtures; feature flags per institution |
| Owner decisions | States/jurisdictions in scope; external advisor |

---

## Cross-cutting dependencies

- Activate `HR` module only when Phase B+ UI is ready (today: INACTIVE placeholder).
- Keep academic attendance and placement drive attendance untouched.
- No Production biometric or payroll processing without separate owner authorization beyond this plan.

## Explicit non-actions (this document)

No code implementation, migrations, device connections, or live payroll runs are authorized by publishing this plan.
