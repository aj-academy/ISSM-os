# ISSM HR Data Model & Authorization (Proposed)

**Status:** Design sketch for review — not a migration  
**Date:** 2026-11-09  

## Existing ISSM anchors (reuse)

| Existing | Role in HRMS |
|---|---|
| `institutions` | Tenant |
| `campuses` / `user_campus_access` | Campus isolation |
| `users` (= `auth.users`) | Login identity |
| `faculty_profiles` + `employee_id` | Optional link for teaching staff |
| `modules` row `HR` (INACTIVE) | Future module activation |
| `user_module_access` / module roles | Pattern for HR roles |
| Academic attendance tables | **Out of bounds** for payroll |

---

## Proposed logical entities (names illustrative)

### Employee & employment

- `hr_employees` — institution-scoped person; optional `user_id`, optional `faculty_profile_id`
- `hr_employment_periods` — join/exit, probation, contract category, designation, department_id, primary campus
- `hr_departments` / `hr_designations` — masters
- `hr_employee_campus_assignments` — effective-dated campus postings (transfers)

### Biometric

- `hr_biometric_sources` — vendor/site metadata (no secrets in table plaintext if avoidable)
- `hr_biometric_devices` — device_id, campus/site, status
- `hr_employee_biometric_maps` — vendor_emp_code ↔ employee; effective dates
- `hr_attendance_raw_events` — **append-only** punches/events + provenance
- `hr_attendance_import_batches` — connector run provenance
- `hr_attendance_day_facts` — calculated daily status (mutable via audited correction workflow)
- `hr_attendance_corrections` — audit trail for overrides
- `hr_attendance_period_snapshots` — frozen input for payroll

### Time & leave

- `hr_shifts` / `hr_shift_assignments`
- `hr_holiday_calendars` / `hr_holidays`
- `hr_leave_types` / `hr_leave_balances` / `hr_leave_requests` / approvals

### Payroll

- `hr_salary_structures` + components (effective-dated)
- `hr_employee_salary_assignments`
- `hr_payroll_periods` — lifecycle states
- `hr_payroll_runs` / `hr_payroll_run_lines`
- `hr_payslips` — private object storage pointers
- `hr_payroll_adjustments`
- Statutory rule packs — **placeholder / disabled**

### Audit

- Pay-affecting audit log (who/when/why/before/after) for salary, attendance approval, payroll lock, payslip release.

---

## Authorization principles

1. **Least privilege** — salary, bank, tax fields are separate permission keys.
2. **Institution scope** — all HR rows carry `institution_id`; RLS/helper parity with Academics/Admissions.
3. **Campus scope** — list/filter by assignment; GSA has no routine campus row (existing pattern).
4. **Role split**
   - HR Admin ≠ Payroll Approver by default
   - Institution Module Admin ≠ salary visibility
   - Employee sees only self-service surfaces
5. **Payslip IDOR denial** — access by ownership + period release flag; no enumerable public URLs.
6. **Connector credentials** — server-only secrets; never client-exposed.
7. **Raw events** — readable by HR ops; not editable; not employee-writable.

---

## Suggested HR module roles (illustrative)

| Role | Typical powers |
|---|---|
| `HR_ADMIN` | Employees, maps, attendance exceptions, leave admin |
| `HR_VIEWER` | Read-only HR ops dashboards |
| `PAYROLL_PREPARER` | Structures, draft runs, previews |
| `PAYROLL_APPROVER` | Approve/lock/release |
| `EMPLOYEE_SELF` | Own attendance/leave/payslips |

Global Super Admin: module enablement + audit break-glass — **not** default payroll clerk.

---

## Security & compliance controls (design)

- Encrypt/restrict bank and tax attributes at rest where platform supports.
- Private payslip bucket with signed short-lived URLs.
- Data minimization: store punch identity + time, not biometrics templates.
- Retention: raw events vs payslips vs audits — owner policy required.
- Background jobs: controlled, logged, retry-safe, no unapproved SMS/email blasts.
- Indian statutory calculations gated behind verified effective-dated rule packs + legal review.

---

## Test themes (synthetic data only)

- Normal punches; missing checkout; duplicates; delayed sync; multi-shift; leave overrides absence; correction → payroll; half-day/late; mid-month join/exit; campus permission boundaries; unauthorized salary access; recalculation + lock; payslip IDOR; cross-institution isolation.

---

## Migration caution

No migrations in this phase. Future DDL must follow `docs/DATABASE_MIGRATION_RULES.md`, remain institution-scoped, and never weaken academic attendance RLS.
