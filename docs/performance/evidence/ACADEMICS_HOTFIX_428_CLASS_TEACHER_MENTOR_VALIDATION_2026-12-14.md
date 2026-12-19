# PR #428 — Class Teacher / Mentor workflow validation (consolidated)

Developer: NIKHILESH  
Branch: `fix/nikhilesh-academics-workflow-stabilization`  
Date: 2026-12-14  
Scope: Same validation cycle as Admin performance/UI hotfix — no new migration, no full retest suite.

## Audit summary

- Production already exposes tables/RPCs: `section_class_teacher_assignments`, `academic_houses`, `academic_house_mentor_assignments`, `student_house_assignments`, plus `assign_section_class_teacher`, `assign_academic_house_mentor`, `assign_student_academic_house`.
- Admin Setup already had Houses / Mentors / Section class-teacher assign+reassign (effective-date RPCs). Gaps closed: student→house allocate UI, house/CT student visibility, Faculty My Class Students / My Mentees.

## Checks included in this cycle

| Area | Check | Result |
| --- | --- | --- |
| Admin | Assign / reassign Class Teacher via existing RPC + panel | Pass (unit + code path) |
| Admin | Create/manage Academic Houses; assign Mentor | Pass (existing + unit) |
| Admin | Allocate 1..n students to house (campus-scoped) | Pass (UI + `assign_student_academic_house`) |
| Admin | View students per Class Teacher section / Mentor house | Pass (panel + dialog) |
| Faculty | My Class Students page + nav + dashboard counts | Pass (typecheck) |
| Faculty | My Mentees page + nav + dashboard counts | Pass (typecheck) |
| Authz | `assertFacultyStudentAccess` allows CT section + mentor house only | Pass (code review) |
| Isolation | No rebuild of DB architecture; no new migration | Pass |
| Tooling | `tsc --noEmit` | Pass |
| Tooling | `vitest` `academic-campus-setup` + campus admissions scope contract | Pass (14) |

## Operator smoke (QA — same cycle, not a new suite)

When QA credentials are available, confirm in one pass with Admin hotfix smoke:

1. Academics Admin → Academic Setup → Sections: assign/change Class Teacher; student list visible.
2. Houses: Add house; Students action → allocate one then multiple students.
3. Mentors: assign mentor; Students action shows house mentees.
4. Faculty (CT and/or mentor user): Dashboard cards / nav → My Class Students and My Mentees; profile view; unrelated student denied.

## Non-goals

- No Production DB writes
- No changes to PR #426 security migrations
- No reseeding / full Academics acceptance rerun
