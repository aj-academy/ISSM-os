# ISSM Existing HR Inventory

**Mode:** Read-only source discovery  
**Date:** 2026-11-09  
**Scope:** `C:\Users\Pavanesh\Desktop\ISSM`  
**Safety:** No Production/QA DB connections, no migrations, no code changes.

## Summary

ISSM today is an institutional OS focused on **Academics**, **Admissions**, and **Placements**. There is **no implemented HRMS or payroll product surface**. Staff identity exists mainly as **faculty profiles** plus **module operator memberships**. Attendance that exists is **student academic attendance** (and placement drive attendance), not employee biometric/timeclock attendance.

| Area | Status |
|---|---|
| Global Super Admin | IMPLEMENTED |
| HR module / menu | PLACEHOLDER |
| Faculty records | PARTIAL (directory, not HR employment) |
| Non-teaching employee master | NOT_IMPLEMENTED |
| Institution / campus membership | IMPLEMENTED (access model) |
| Auth ↔ employee identifiers | IMPLEMENTED (faculty path) |
| Employment / department masters | PARTIAL |
| Staff attendance / punches | NOT_IMPLEMENTED |
| Academic student attendance | IMPLEMENTED |
| Payroll / salary / payslips | NOT_IMPLEMENTED |
| People/attendance reporting | PARTIAL |

---

## 1. Global Super Admin — IMPLEMENTED

**Evidence**

- Routes: `src/app/(protected)/super-admin/`
- Nav: `src/lib/navigation/global-super-admin-links.ts`
- Services: `src/server/services/global-admin/`
- Docs: `docs/GLOBAL_SUPER_ADMIN.md`, `docs/AUTHORIZATION_ARCHITECTURE.md`
- Migration: `supabase/migrations/20260917180000_phase08f_global_super_admin.sql`

**Capability:** Platform users, module access, campuses, audit, data/storage oversight.

**Gap for HR:** GSA console has **no HR/payroll business UI**. Platform invite/access must not be confused with employment HR.

---

## 2. HR-related modules and menus — PLACEHOLDER

**Evidence**

- Active runtime modules only: `ACADEMICS | ADMISSIONS | PLACEMENTS` — `src/lib/modules/catalog.ts`
- DB catalogue seeds inactive modules including `('HR', 'HR', 'INACTIVE')` in `20260917180000_phase08f_global_super_admin.sql`
- No `/hr` app routes, HR nav links, or HR services under `src/`

**Closest existing “people” menus (not HRMS)**

- Academics → Faculty
- Academics → Team / Staff Access
- Admissions → Team
- Super Admin → Users / Access

---

## 3. Faculty and non-teaching staff — PARTIAL / NOT_IMPLEMENTED

### Faculty — PARTIAL (implemented as academic people)

| Item | Path / table |
|---|---|
| Table | `faculty_profiles` — `20260912180000_student_faculty_management.sql` |
| Types | `src/types/people.ts` |
| Service | `src/server/services/faculty-management/faculty.ts` |
| UI | Academics Faculty pages + `src/components/people/` |
| Import | `import_jobs` type `FACULTY` |
| Invite | `src/server/services/academic-mapping/staff-invite.ts` (FACULTY / FACULTY_COORDINATOR) |

Fields include: `user_id`, `institution_id`, `employee_id`, `full_name`, `official_email`, optional `department` / `designation` (free text), `phone`, `status`.

### Non-teaching staff employee master — NOT_IMPLEMENTED

No `staff_profiles`, NTS tables, or non-teaching employee CRUD. “Staff” elsewhere means **module operators** (Admissions memberships, Placement operators), not HR employees.

---

## 4. Institution and campus membership — IMPLEMENTED (access, not employment)

| Concept | Evidence |
|---|---|
| Institution | `users.institution_id`, `faculty_profiles.institution_id` |
| Campus access | `user_campus_access` — `20261013101600_campuses_access_foundation.sql` |
| Faculty campus isolation | RLS/helpers in campus isolation migrations |
| Admissions operators | `admissions_staff_memberships` (institution-scoped role) |

`faculty_profiles` has **no `campus_id`**; campus is via `user_id` → `user_campus_access`.

---

## 5. Auth user IDs and employee identifiers — IMPLEMENTED (faculty)

```
auth.users.id = public.users.id
  → faculty_profiles.user_id (1:1)
  → faculty_profiles.employee_id (business key, unique per institution)
```

Login remains Supabase Auth **email** (`docs/PHASE_04_STUDENT_FACULTY_MANAGEMENT.md`). `employee_id` is not the login username.

**Do not confuse with:** `placement_joinings.employee_id` (employer ID for placed students).

**Naming note:** Some scripts reference `employee_code`; faculty schema uses **`employee_id`**.

---

## 6. Employment details and departments — PARTIAL

| Present | Missing |
|---|---|
| Free-text `department`, `designation` on faculty | Department master |
| ACTIVE/INACTIVE faculty status | Joining / probation / exit dates |
| | Employment type / contract category |
| | Reporting manager / grade / cost centre |

Unresolved historical note: department master absent (`user_role_scopes.department_key` comments in academic masters migration era).

---

## 7. Staff attendance — NOT_IMPLEMENTED

No staff punch tables, biometric event stores, shift schedules for employees, or employee timesheet UI.

Faculty attendance screens mark **student** class attendance (`src/server/services/attendance/faculty-workspace.ts`). Session conduct values like `FACULTY_LEAVE` mean the **class was not held**, not a faculty payroll timesheet.

---

## 8. Academic student attendance — IMPLEMENTED

| Layer | Evidence |
|---|---|
| Foundation | `20260922120100_academics_attendance_foundation.sql` |
| Policy | `20260922180000_academics_attendance_policy_9d.sql`, `src/lib/attendance/policy.ts` |
| Services | `src/server/services/attendance/` |
| Export API | `src/app/api/attendance/export/route.ts` |
| Docs | `docs/PHASE_09A_ATTENDANCE_FOUNDATION.md`, `docs/PHASE_09E_ATTENDANCE_REPORTS.md` |

Also separate: `placement_drive_attendance` (student drive-day mark) — not academic and not HR.

---

## 9. Payroll / salary — NOT_IMPLEMENTED

No payroll migrations, salary structures, payslips, statutory engines, bank export, or payroll UI/services found.

`FINANCE_OFFICER` in Admissions is CRM/fees context, not payroll.

---

## 10. Reporting / export — PARTIAL

| Capability | Status |
|---|---|
| Academic attendance CSV/reports | IMPLEMENTED |
| Faculty/people bulk import | IMPLEMENTED |
| Faculty HR roster / biometric punch export | NOT_FOUND |
| Payroll reports | NOT_IMPLEMENTED |

---

## Reuse guidance (do not duplicate)

Reuse as foundations for HRMS design:

1. **Identity & tenancy:** `users`, institution scoping, `user_campus_access`, GSA vs institution roles.
2. **Faculty directory + `employee_id`:** candidate seed for teaching employees — extend carefully; do not overload academic faculty UX with payroll screens.
3. **Module gateway pattern:** activate a real `HR` module only when product-ready; keep inactive until then.
4. **Academic attendance stack:** keep isolated; never feed class marks into payroll.

Do **not** treat Admissions/Placement “staff” memberships as employment records.
