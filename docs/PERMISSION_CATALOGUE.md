# Permission catalogue

Permissions are seeded in `supabase/migrations/20260917180000_phase08f_global_super_admin.sql`.

## Global keys

- `global.users.view` / `global.users.manage`
- `global.modules.manage`
- `global.module_access.manage`
- `global.admins.manage`
- `global.audit.view`
- `global.settings.manage`

## Academics (sample)

- `academics.dashboard.view`
- `academics.students.*`
- `academics.faculty.*`
- `academics.mappings.*`
- `academics.timetable.*`
- `academics.notifications.view`
- Attendance keys are reserved and must not be enforced until Attendance is approved

## Admissions / Placements (sample)

- `admissions.dashboard.view` / `admissions.team.manage`
- `placements.dashboard.view` / `placements.companies.manage` / `placements.drives.manage`
- `placements.eligibility.manage` / `placements.registrations.view` / `placements.attendance.manage`
- Granted to `MODULE_ADMIN` and `PLACEMENT_COORDINATOR` (Phase 8H). Not granted to Student.

## Enforcement today

Application services still primarily gate on roles (`GLOBAL_SUPER_ADMIN`, `MODULE_ADMIN`, operational roles) and module access. Permission rows document the intended catalogue; fine-grained key checks can be layered later without changing RLS ownership.
