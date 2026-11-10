# ISSM HR + Biometric + Payroll Architecture (Proposed)

**Status:** Design proposal only — not implemented  
**Date:** 2026-11-09  
**Constraint:** Raw device events are immutable evidence. Never calculate wages from unvalidated punches.

---

## Layered data flow

```
[1] Biometric source / vendor software / devices
        │  (identifiers + timestamps only; no fingerprint templates/images by default)
        ▼
[2] Secure integration connector  (edge/worker; secrets outside Next.js request path)
        │  authenticated pull/push; idempotent batches
        ▼
[3] Raw attendance event ingestion  (append-only)
        │  source, original_event_id, device_id, employee_device_code, punched_at, ingested_at, provenance
        ▼
[4] Staff identity mapping  (employee ↔ ISSM user / employee_master / campus)
        ▼
[5] Event normalization  (timezone → IST canonical; clock-drift bounds)
        ▼
[6] Duplicate & late-event reconciliation  (dedupe on provenance; late sync windows)
        ▼
[7] Shift / calendar matching  (roster, holidays, cross-midnight)
        ▼
[8] Attendance calculation  (daily status: present/absent/late/missing punch/half-day)
        ▼
[9] HR correction & approval  (audited overrides; unresolved queue)
        ▼
[10] Payroll attendance snapshot  (frozen, approved-only input to payroll engine)
```

---

## Layer requirements

### 1–2 Source & connector

- Vendor-agnostic connector interface (file drop, DB view, REST, SDK — **chosen after vendor discovery**).
- Connector authenticates with vaulted credentials; least network exposure.
- Emits structured events; never stores biometric templates unless separately approved.
- Multi-campus: tag `campus_id` / `device_site_id` from vendor topology.

### 3 Raw events (immutable)

- Append-only store; corrections create **new** derived records, not in-place edits of raw rows.
- Unique constraint on `(source_system, original_event_id)` or content hash to prevent re-import duplicates.
- Retain import batch id, file name, connector run id.

### 4 Identity mapping

- Map vendor employee/device codes → ISSM `hr_employees` (proposed) / existing `faculty_profiles.employee_id` where applicable.
- Support join/exit dates; ignore punches outside employment window.
- Support campus transfers with effective dating.

### 5–6 Normalize & reconcile

- Canonical timestamp in IST; store device-local + offset if available.
- Clock-drift policy (quarantine outliers).
- Offline device: accept delayed events with `synced_at` ≠ `punched_at`.
- Multiple IN/OUT → pair by shift rules; leftover = missing punch exception.

### 7–8 Shift & attendance calculation

- Shift templates + employee assignments.
- Cross-midnight shifts use shift definition, not calendar midnight alone.
- Holidays / weekly offs from HR calendar (not academic college-leave table).
- Output daily attendance facts **separate** from payroll.

### 9 HR correction & approval

- Manual corrections require reason + actor + before/after.
- Missing punch workflows; supervisor/HR approval hierarchy.
- Dashboards: sync health, present/absent/late/missing, pending corrections.

### 10 Payroll snapshot

- Period lock freezes approved attendance into a snapshot.
- Payroll engine reads **snapshot only**.
- Incomplete/unresolved exceptions **block** payroll run readiness.
- Never auto-pay from raw punches.

---

## Domain separation

| Domain | Purpose | Mix into payroll? |
|---|---|---|
| Academic student attendance | Class presence | **No** |
| Placement drive attendance | Drive-day student mark | **No** |
| Staff biometric attendance | Employment time | **Yes, after approval** |
| Staff leave | Approved absence/pay rules | **Yes, after approval** |

---

## HR management (proposed product scope)

- Employee master linked to ISSM identities (`users`, optional faculty link).
- Employment details, department/designation masters, contract categories.
- Institution + campus assignments (effective-dated).
- Teaching vs non-teaching classification.
- Joining / probation / exit lifecycle.
- Shift scheduling, holiday calendar, leave management.
- Biometric ID mapping, attendance review, HR approval hierarchy.
- Employee self-service (attendance view, leave, payslips).
- Access-controlled HR documents.

---

## Payroll engine (proposed)

Independently specified, **unit-tested** engine:

- Effective-dated salary structures; earnings/deduction components.
- Payable days from **approved** attendance + leave.
- Absence / LOP **without double deduction**.
- Mid-month join/exit proration.
- Approved overtime & adjustments.
- Preview → maker-checker → lock → payslip release.
- Controlled reversal with history.
- Bank export design (safe, audited) — **no live payment initiation**.
- Statutory PF/ESI/PT/TDS: **disabled** until verified rule packs.

---

## Super Admin / roles (experience)

| Role | Responsibility |
|---|---|
| Global Super Admin | Enable HR module, institution onboarding, break-glass audit — **not** routine salary viewing |
| Institution admin | Operational oversight within policy — **no automatic** bank/tax access |
| HR administrator | Employees, mapping, attendance exceptions, leave |
| Payroll preparer | Structures, preview, run draft |
| Payroll approver | Approve/lock/release |
| Employee/faculty | Self-service only |

Premium HR dashboard (institution/campus scoped): headcount, sync health, present/absent/late/missing, pending corrections, leave queue, payroll readiness, approvals, payslip publication, exceptions.

---

## Non-negotiables

1. No wages from unvalidated punches.
2. No fingerprint templates/images unless independently approved.
3. No cross-institution HR leakage.
4. No academic attendance reuse for payroll.
5. No production biometric or payroll processing under this discovery phase.
