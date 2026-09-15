# Phase 6 — Role Dashboards with Real Data

Role-specific dashboards using only modules that already exist. Timetable, attendance, assessments, marks, documents, announcements, and notifications are not implemented and are not shown as fake cards.

## Dashboard purpose per role

| Role | Purpose |
|---|---|
| Super Admin | Institution-wide academic governance and setup visibility |
| Faculty Coordinator | Academic coordination inside assigned `user_role_scopes` only |
| Faculty | Own teaching work from ACTIVE `faculty_assignments` |
| Student | Own identity and ACTIVE academic placement |

Dashboards are not cloned from Super Admin. Each role has its own server query service and DTO.

## Available real metrics

### Super Admin

- Active student profiles
- Active faculty profiles
- Active programmes
- ACTIVE student academic enrolments
- ACTIVE faculty assignments
- Active students with no ACTIVE enrolment
- Pending Phase 4 import academic mappings
- Structure counts: programme, batch, semester, section, subject
- Recent students / faculty / enrolment / mapping activity (safe labels only)

### Faculty Coordinator

- ACTIVE enrolments in scope
- ACTIVE faculty assignments in scope
- Distinct faculty teaching in scope
- Distinct sections in scope
- Distinct assigned subjects in scope
- Readable scope summary
- Recent in-scope mapping activity

Students without placement are **not** shown. Unenrolled students have no programme/batch/section, so they cannot be attributed to coordinator scope without leaking institution-wide identity data.

### Faculty

- Active class count
- Distinct subjects
- Distinct sections
- Deduplicated mapped students (ACTIVE assignments ⋈ ACTIVE enrolments on programme/batch/semester/section)
- Class list: subject, programme, batch, semester, section

### Student

- Name, register number, profile status
- Current placement from own ACTIVE enrolment
- Previous CLOSED enrolment count

If there is no ACTIVE enrolment: “Your academic placement has not been assigned yet.” Import payload is never used as placement.

## Intentionally deferred future metrics

| Later phase | Metric not shown now |
|---|---|
| Phase 7 Timetable | Today’s classes |
| Phase 8 Notifications | Unread notifications |
| Phase 9 Attendance | Attendance %, pending, low attendance |
| Phase 10 Assessments | Upcoming assessments |
| Phase 11 Marks | Marks pending / recent result |
| Phase 12 Documents | Pending document requests |

Dashboard UI is modular (`MetricCard`, `EmptyDashboardState`, `SectionHeader`, `QuickAction`, `AcademicPlacementCard`, `ScopeSummary`) so those cards can be added later without inventing values now.

## Dashboard query architecture

```
src/server/services/dashboard/
  super-admin-dashboard.ts   requireSuperAdmin()
  coordinator-dashboard.ts   requireRole(FACULTY_COORDINATOR) + scopes
  faculty-dashboard.ts       faculty profile from session
  student-dashboard.ts       student profile from session
```

React pages do not contain database queries. Browser-supplied `studentId`, `facultyId`, or `institutionId` is never treated as identity.

Aggregates:

- Super Admin: `super_admin_dashboard_counts()` SECURITY **INVOKER** (RLS applies)
- Coordinator: `coordinator_dashboard_counts()` SECURITY **INVOKER** (RLS via `coordinator_has_scope`)
- Students without enrolment: `count_active_students_without_enrolment()` SECURITY **INVOKER**

Routine dashboard reads are not written to `audit_logs`.

## Coordinator scoping

If the user has `FACULTY_COORDINATOR` but no active academic scope, the service returns `{ hasScope: false }` and **does not** call aggregate queries. The UI shows:

> No academic scope has been assigned to your account.

It never falls back to institution-wide counts. Programme B student/faculty/mapping counts are not visible to a Programme A coordinator, including as aggregates.

## Faculty mapping derivation

“My Mapped Students” = distinct `student_profile_id` where:

- faculty has ACTIVE `faculty_assignments`
- student has ACTIVE `student_academic_enrolments`
- programme, batch, semester, and section match

The same student taught in multiple subjects counts once.

No assignment: “No active classes are currently assigned.” No student-directory fallback.

## Student own-record derivation

`student_profile_id` comes from `auth.uid()` → `student_profiles.user_id`. The dashboard function accepts no profile id argument.

## Coordinator faculty-selector hardening

Phase 5 allowed Coordinators institution-wide `SELECT` on `faculty_profiles` so they could pick faculty while creating a mapping. That policy is dropped.

Replacement:

- `list_faculty_mapping_options()` SECURITY DEFINER — ACTIVE faculty in the session institution; returns only `faculty_profile_id`, `employee_id`, `full_name`, `department`, `designation`, `status`
- `faculty_is_selectable_for_mapping(id)` SECURITY DEFINER — boolean only, used when creating an assignment

Not returned: phone, email, `user_id`, auth data, role internals, audit fields.

Server wrapper: `src/server/services/academic-mapping/faculty-selector.ts`.

## SECURITY DEFINER review

Reviewed helpers (Phase 5 + Phase 6):

| Function | Definer? | search_path | Caller identity | EXECUTE | Returns |
|---|---|---|---|---|---|
| `current_student_profile_id()` | DEFINER | `public` | `auth.uid()` | authenticated | own profile id or null |
| `current_faculty_profile_id()` | DEFINER | `public` | `auth.uid()` | authenticated | own profile id or null |
| `coordinator_has_scope(...)` | DEFINER | `public` | `auth.uid()` via `user_roles` | authenticated | boolean |
| `faculty_has_assignment(...)` | DEFINER | `public` | `current_faculty_profile_id()` | authenticated | boolean |
| `faculty_can_access_student(...)` | DEFINER | `public` | faculty helper + enrolment | authenticated | boolean |
| `list_faculty_mapping_options()` | DEFINER | `public` | session institution + SA/coordinator | authenticated | mapping DTO rows |
| `faculty_is_selectable_for_mapping()` | DEFINER | `public` | same | authenticated | boolean |

Checks:

- No caller-supplied user id can impersonate another user
- Institution boundary uses `current_app_user_institution_id()`
- No full `faculty_profiles` / `student_profiles` dump
- `progress_student_enrolment`, `super_admin_dashboard_counts`, `coordinator_dashboard_counts`, and `count_active_students_without_enrolment` are SECURITY **INVOKER** so RLS remains in force

Justification for the two new DEFINER functions: Coordinators must resolve a faculty name/employee id for mapping without a table-level SELECT policy on `faculty_profiles`.

## Tests

Offline: DASH-SA-01–04, DASH-CO-01–06, DASH-FAC-01–04, DASH-STU-01–04, SEC-DASH-01–04.

Live database/RLS tests remain skipped until a development Supabase project exists.

## Supabase live-test status

**SKIPPED — SUPABASE NOT CONFIGURED**
