# Module Admin model

`MODULE_ADMIN` is assigned **per module** via `user_module_roles` (joined to `modules` + `roles`).

## Requirements

1. Active `user_module_access` for that module
2. Active `user_module_roles` row with role `MODULE_ADMIN` for that module
3. User status `ACTIVE`

Global Super Admin bypasses (1) and (2) in the application layer and via SQL helpers `is_module_admin(p_module)`.

## Module admin shells

| Module | Admin shell | Service gate |
|---|---|---|
| Academics | `/academics/admin` | `requireAcademicAdmin()` / `requireModuleAdmin('ACADEMICS')` |
| Admissions | `/admissions/admin` | `requireModuleAdmin('ADMISSIONS')` / Admissions team helpers |
| Placements | `/placements/admin` | `requireModuleAdmin('PLACEMENTS')` |

## Dev identities

| Label | Email | Module |
|---|---|---|
| academicsAdmin | academics-admin@issm.test | ACADEMICS |
| admissionsAdmin | admissions-admin@issm.test | ADMISSIONS |
| placementsAdmin | placements-admin@issm.test | PLACEMENTS |

Env keys: `E2E_ACADEMICS_ADMIN_*`, `E2E_ADMISSIONS_ADMIN_*`, `E2E_PLACEMENTS_ADMIN_*`.
