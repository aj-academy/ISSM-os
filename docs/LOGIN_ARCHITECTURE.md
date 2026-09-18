# Login architecture

ISSM College OS uses **one** central authentication system: **Supabase Auth**.

There are no separate Auth databases for Academics, Admissions, Placements, or a future Student Portal.

## Public module gateway

`/` links only to:

- `/academics/login`
- `/admissions/login`
- `/placements/login`

Global Super Admin login (`/super-admin/login`) is **not** linked from the public gateway.

## Module login + role dropdown

Each module login collects:

- Email
- Password
- **Sign in as** (requested role)

The dropdown is UX only. The browser submits a **requested** role code. The server must verify that the authenticated user actually holds that role for the selected module before redirecting.

### Academics

| Label | Code | Workspace |
|---|---|---|
| Admin | `MODULE_ADMIN` | `/academics/admin` |
| Faculty Coordinator | `FACULTY_COORDINATOR` | `/academics/coordinator` |
| Faculty | `FACULTY` | `/academics/faculty` |
| Student | `STUDENT` | `/academics/student` |

### Admissions

| Label | Code | Workspace |
|---|---|---|
| Admin | `MODULE_ADMIN` | `/admissions/admin` |
| Admissions Officer | `ADMISSIONS_ADMIN` | `/admissions/dashboard` |

`ADMISSIONS_ADMIN` remains the existing Admissions staff membership role.
The UI label **Admissions Officer** clarifies it is not Module Admin.

### Placements

| Label | Code | Workspace |
|---|---|---|
| Placement Head | `MODULE_ADMIN` | `/placements/admin` |
| Placement Coordinator | `PLACEMENT_COORDINATOR` | `/placements/coordinator` |
| Student | `STUDENT` | `/placements/my-drives` |

**Placement Head** is a display label only. Authorization role is still `MODULE_ADMIN`
for the PLACEMENTS module. Do not invent `PLACEMENT_HEAD` / `PLACEMENT_ADMIN`.

**Placement Coordinator** is a real MODULE-scoped role (`PLACEMENT_COORDINATOR`) with
operational Placement permissions. It is not Module Admin and not Global Super Admin.

### Global Super Admin

`/super-admin/login` — email + password only. No role dropdown. Server requires `GLOBAL_SUPER_ADMIN`.

## Server sequence

1. Zod-validate input
2. Supabase `signInWithPassword`
3. Load application user (`auth.uid()`)
4. Verify ACTIVE status
5. Verify module access (or Global Super Admin)
6. Verify requested role against `user_module_roles` / `user_roles` / Admissions memberships
7. Audit `AUTH_LOGIN`
8. Redirect to the authorized workspace for that role

Never trust browser-supplied user ids, permission lists, or scopes.
