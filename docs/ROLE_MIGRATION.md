# Role migration (Phase 8F)

## Database

Migration: `supabase/migrations/20260917180000_phase08f_global_super_admin.sql`

- Adds `GLOBAL_SUPER_ADMIN` and `MODULE_ADMIN`
- Marks `SUPER_ADMIN` deprecated
- Migrates active `SUPER_ADMIN` user_roles → `GLOBAL_SUPER_ADMIN`
- Seeds `user_module_roles` MODULE_ADMIN for former platform admins with module access
- Retargets module-domain RLS helpers from raw `is_super_admin()` toward `is_module_admin(...)` / `is_global_super_admin()`

## Application

- Prefer `GLOBAL_SUPER_ADMIN` / `MODULE_ADMIN` in new code
- `SUPER_ADMIN` remains a valid `RoleCode` for type compatibility and legacy sessions
- `isGlobalSuperAdminRole()` accepts `GLOBAL_SUPER_ADMIN` **or** `SUPER_ADMIN`
- Academics routes live under `/academics/admin` (App Router folder `academics-admin`)
- `/super-admin` is the Global platform console (not Academics)

## Provisioning

Re-run `node scripts/provision-dev-identities.mjs` after applying the SQL migration so GSA and module-admin identities match the new model.
