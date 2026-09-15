# Phase 5 — Academic Enrolments & Faculty-Class Mapping

Authorization foundation for later timetable, attendance, assessments, marks, and documents. Those modules are not built yet.

## Student academic enrolment model

Source of truth: `student_academic_enrolments` where `status = ACTIVE`.

There are no `current_programme_id` / `current_batch_id` columns on `student_profiles`. Student identity stays on the profile. Placement changes over time by closing one enrolment and creating another.

Statuses: `ACTIVE`, `CLOSED`.

A student may have at most one ACTIVE enrolment. PostgreSQL partial unique index: `student_academic_enrolments_one_active_uidx`.

Hierarchy must match Phase 3 masters:

- batch belongs to programme
- semester belongs to programme
- section belongs to batch + semester
- specialization, if present, belongs to programme
- all rows share the session institution
- archived masters cannot be used for new enrolments

## Progression lifecycle

1. Authorize Super Admin or in-scope Coordinator
2. Revalidate the new hierarchy
3. Require an ACTIVE student and an ACTIVE current enrolment
4. Reject no-op (same programme/batch/semester/section/specialization)
5. Call `progress_student_enrolment` (SECURITY INVOKER, one transaction)
6. Old row → `CLOSED` + `effective_to`
7. New row → `ACTIVE` + `effective_from`
8. Audit `STUDENT_PROGRESSED` and `ENROLMENT_CLOSED`

Bulk progression is not implemented.

Inactive students cannot receive a new ACTIVE enrolment.

## Faculty assignment model

Source of truth for teaching authorization: ACTIVE `faculty_assignments`.

Not derived from role alone, department text, dropdowns, or a browser `section_id`.

Exact duplicate ACTIVE rows (same faculty + subject + programme + batch + semester + section) are blocked. Multiple faculty on the same subject/class are allowed. One faculty may teach several subjects/sections.

Ending a mapping sets `ENDED` + `effective_to`. Rows are never deleted.

Inactive faculty cannot receive new assignments. Existing ACTIVE assignments stay until a Super Admin or in-scope Coordinator ends them.

Archived masters cannot be selected for new assignments. History may still reference them.

## Coordinator scope model

`user_role_scopes` is now enforced.

Matching semantics:

| Stored scope | Meaning |
|---|---|
| `programme_id` only | All descendants of that programme |
| + `batch_id` | That batch and its sections/semesters |
| + `semester_id` | That semester within the programme/batch |
| + `section_id` | That section only |

NULL means “all descendants at that level”. A set dimension must equal the target.

Contradictory combinations (batch from another programme, section from another batch) are rejected when Super Admin assigns scope.

Coordinator may:

- view enrolments and assignments inside scope
- create/end faculty-class mappings inside scope (Academic spec: manage faculty-class mapping in authorized scope)
- assign/progress enrolments inside scope

Coordinator cannot operate on Programme B while scoped to Programme A.

## Faculty access model

`assertFacultyStudentAccess` requires:

- authenticated faculty
- ACTIVE faculty assignment
- student ACTIVE enrolment
- matching programme + batch + semester + section

Faculty get `/academics/faculty/classes` from their own assignments only. There is no general student list.

## Pending import mapping

Phase 4 stored `pendingAcademicMapping` on import rows. Phase 5 adds:

- `academic_mapping_status` (`NONE`, `PENDING`, `APPLIED`, `SKIPPED`)
- `academic_mapping_applied_at`
- `academic_mapping_enrolment_id`

Apply flow: Super Admin previews resolved masters → confirms one row → revalidates IDs → creates enrolment or reuses an identical active one → marks `APPLIED`. Running twice does not create a second ACTIVE enrolment.

Old JSON is never trusted blindly.

## RLS

Enabled and forced on both new tables. No DELETE grants.

SQL helpers (SECURITY DEFINER, `search_path = public`, EXECUTE to authenticated only):

- `current_student_profile_id()`
- `current_faculty_profile_id()`
- `coordinator_has_scope(programme, batch, semester, section)`
- `faculty_has_assignment(...)`
- `faculty_can_access_student(student_profile_id)`

`progress_student_enrolment` is SECURITY INVOKER so RLS still applies.

Student profiles: coordinator sees only students with an in-scope enrolment; faculty sees only mapped students.

Server Actions still call `assertCoordinatorAcademicScope` / `assertFacultyAssignmentAccess`. RLS is defence in depth.

## Routes

- `/academics/super-admin/students/[id]/academic`
- `/academics/super-admin/mappings`
- `/academics/super-admin/pending-mappings`
- `/academics/super-admin/scopes`
- `/academics/coordinator/enrolments`
- `/academics/coordinator/mappings`
- `/academics/coordinator/students/[id]`
- `/academics/faculty/classes`
- `/academics/faculty/classes/[assignmentId]`
- Student profile now shows current and historical placement

## Live Supabase test status

**SKIPPED — SUPABASE NOT CONFIGURED**

## Unresolved

- DEC-01 real programme/batch/semester names
- DEC-02 login identifier
