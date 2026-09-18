# Module Admin model

`MODULE_ADMIN` is assigned **per module** via `user_module_roles` (joined to `modules` + `roles`).

## Requirements

1. Active `user_module_access` for that module
2. Active `user_module_roles` row with role `MODULE_ADMIN` for that module
3. User status `ACTIVE`

Global Super Admin bypasses (1) and (2) in the application layer and via SQL helpers `is_module_admin(p_module)`.

## Module admin shells

| Module | Admin shell | Service gate | Display label |
|---|---|---|---|
| Academics | `/academics/admin` | `requireAcademicAdmin()` / `requireModuleAdmin('ACADEMICS')` | Admin |
| Admissions | `/admissions/admin` | `requireModuleAdmin('ADMISSIONS')` / Admissions team helpers | Admin |
| Placements | `/placements/admin` | `requireModuleAdmin('PLACEMENTS')` | **Placement Head** |

Placement Head is display-only naming for Placements `MODULE_ADMIN`. Authorization code remains `MODULE_ADMIN`.

## Placement operational role (not Module Admin)

| Role | Scope | Shell | Gate |
|---|---|---|---|
| `PLACEMENT_COORDINATOR` | MODULE / PLACEMENTS | `/placements/coordinator` | `requirePlacementOperator()` |

Placement Coordinator receives operational Placement permissions only (companies, drives,
eligibility, registrations view, attendance). It must not receive `global.*`, module-access
administration, or role-administration privileges.

## Dev identities (Phase 8H)

| Label | Email | Module | Role |
|---|---|---|---|
| placementsHead | placements-admin-ui@issm.test | PLACEMENTS | `MODULE_ADMIN` (display: Placement Head) |
| placementsCoordinator | placements-coordinator-ui@issm.test | PLACEMENTS | `PLACEMENT_COORDINATOR` |
| placementsStudent | placements-student-ui@issm.test | PLACEMENTS | `STUDENT` |
| admissionsAdmin | admissions-admin-ui@issm.test | ADMISSIONS | `MODULE_ADMIN` |
| admissionsOfficer | admissions-officer-ui@issm.test | ADMISSIONS | `ADMISSIONS_ADMIN` |

Env keys: `DEV_PLACEMENTS_HEAD_*`, `DEV_PLACEMENTS_COORDINATOR_*`, `DEV_PLACEMENTS_STUDENT_*`,
`DEV_ADMISSIONS_ADMIN_*`, `DEV_ADMISSIONS_OFFICER_*` in `.env.identities.local`.
