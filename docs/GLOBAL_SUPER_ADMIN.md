# Global Super Admin

Global Super Admin (`GLOBAL_SUPER_ADMIN`) is the institution platform role.

## Surfaces

- Login: `/super-admin/login` (`module=GLOBAL`)
- Console: `/super-admin/dashboard`, `/users`, `/modules`, `/module-access`, `/admins`, `/roles`, `/permissions`, `/audit`, `/settings`
- Guard: `guardGlobalSuperAdminRoute()` / `requireGlobalSuperAdmin()`

## Privileges

- Enter any product module without a prior `user_module_access` row (application layer)
- Listed for all of `ACADEMICS` / `ADMISSIONS` / `PLACEMENTS` in `listAuthorizedModules`
- Satisfy module-admin and legacy Super Admin service checks
- Alone may grant module access (`grantModuleAccess`)

## Not in scope for this role UI

- Attendance business logic
- Day-to-day Academics/Admissions/Placements operations (use each module’s admin shell)

## Dev identities

`scripts/provision-dev-identities.mjs` provisions `super-admin@issm.test` as `GLOBAL_SUPER_ADMIN`.

Env aliases (same account):

- `E2E_SUPER_ADMIN_EMAIL` / `E2E_SUPER_ADMIN_PASSWORD`
- `E2E_GLOBAL_SUPER_ADMIN_EMAIL` / `E2E_GLOBAL_SUPER_ADMIN_PASSWORD`
