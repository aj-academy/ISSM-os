# Authorization architecture

ISSM uses one identity across product modules. Authorization has three layers:

1. **Session roles** (`user_roles` → `roles.code`)
2. **Module access** (`user_module_access`) — may the user enter a product module?
3. **Module roles** (`user_module_roles`) — what privilege do they hold inside a module?

## Platform vs module privilege

| Role | Scope | Meaning |
|---|---|---|
| `GLOBAL_SUPER_ADMIN` | Platform | Institution-wide console at `/super-admin/*`. Bypasses module-access checks. |
| `MODULE_ADMIN` | Per module | Admin of one product module (Academics / Admissions / Placements). Placements UI label: **Placement Head**. |
| `SUPER_ADMIN` | Deprecated | Legacy alias accepted as global platform admin during transition. |
| `FACULTY_COORDINATOR` / `FACULTY` / `STUDENT` | Module | Existing Academics (and shared) operational roles. |
| `PLACEMENT_COORDINATOR` | MODULE / PLACEMENTS | Operational Placement Coordinator (not Module Admin). |

## Application helpers

- `requireGlobalSuperAdmin()` — platform console and module-access grants
- `requireModuleAdmin(module)` — module admin services (GSA also passes)
- `requireAcademicAdmin()` — alias for Academics module admin
- `requireModule` / `requireModuleRole` — module entry + role checks (`satisfiesAdminRole` treats GSA / module admin as satisfying legacy `SUPER_ADMIN` requirements)
- `requirePlacementOperator()` — Placement Head (`MODULE_ADMIN` / GSA) or `PLACEMENT_COORDINATOR` for operational Placement services

## Ownership

Shared authz (`src/server/authz/*`, `src/types/roles.ts`, `src/proxy.ts`, login actions) is **shared infrastructure**. Module owners must not invent parallel privilege models. See `docs/DEVELOPER_WORKFLOW.md`.

## Smart login landing (no requested role)

Login pages submit email + password only. Any browser `requestedRole` is ignored.

Server flow (see `loginAction` + `resolvePostLoginLanding`):

1. Authenticate with Supabase Auth
2. Confirm application user is ACTIVE
3. Resolve authorized modules and highest held login role per module from live grants
4. Apply deterministic landing policy (GSA / single module / multi-module chooser / access-pending / authorized deep link)
5. Redirect

Module login URLs may pass a module **entry preference**; unauthorized module preference → deny. Do not silently redirect into another module from a module-scoped login page.

Role verification helpers (`userHasRequestedModuleRole`) remain for grant checks inside the resolver — never as client authority.

## Related docs

- [`LOGIN_ARCHITECTURE.md`](LOGIN_ARCHITECTURE.md)
- [`auth/smart-login-current-state.md`](auth/smart-login-current-state.md)
- [`auth/smart-login-routing-matrix.md`](auth/smart-login-routing-matrix.md)
- [`DEVELOPMENT_IDENTITIES.md`](DEVELOPMENT_IDENTITIES.md)
- [`GLOBAL_SUPER_ADMIN.md`](GLOBAL_SUPER_ADMIN.md)
- [`MODULE_ADMIN_MODEL.md`](MODULE_ADMIN_MODEL.md)
- [`PERMISSION_CATALOGUE.md`](PERMISSION_CATALOGUE.md)
- [`ROLE_MIGRATION.md`](ROLE_MIGRATION.md)
