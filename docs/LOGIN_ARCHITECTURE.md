# Login architecture

ISSM College OS uses **one** central authentication system: **Supabase Auth**.

There are no separate Auth databases for Academics, Admissions, Placements, or a future Student Portal.

## Unified smart login

Primary entry: **`/login`** — email + password only.

After successful authentication the server resolves the landing destination from live grants
(`resolvePostLoginLanding`). Users do **not** select Global Super Admin, module, or role in the form.

Module login URLs remain for bookmarks and deep-link return:

- `/academics/login`
- `/admissions/login`
- `/placements/login`
- `/super-admin/login`

Those pages use the same email/password form. The module value is an **entry preference** only
(module page → that module when authorized; otherwise deny). It is never an authorization grant.

Global Super Admin login is **not** linked from the public gateway.

See also:

- [`docs/auth/smart-login-current-state.md`](auth/smart-login-current-state.md)
- [`docs/auth/smart-login-routing-matrix.md`](auth/smart-login-routing-matrix.md)

## Role workspaces (server-resolved)

### Academics

| Held role (priority) | Workspace |
|---|---|
| `MODULE_ADMIN` | `/academics/admin` |
| `FACULTY_COORDINATOR` | `/academics/coordinator` |
| `FACULTY` | `/academics/faculty` |
| `STUDENT` | `/academics/student` |

### Admissions

| Held role | Workspace |
|---|---|
| `MODULE_ADMIN` | `/admissions/admin` |
| Admissions staff roles | `/admissions/dashboard` |

### Placements

| Held role | Workspace |
|---|---|
| `MODULE_ADMIN` (Placement Head label) | `/placements/dashboard` |
| `PLACEMENT_COORDINATOR` | `/placements/dashboard` |
| `STUDENT` | `/placements/my-drives` |

### Global Super Admin

`GLOBAL_SUPER_ADMIN` → `/super-admin/dashboard` (module access retained for switching).

## Public module gateway

`/` when signed out offers **Sign in** → `/login`.

When signed in with multiple authorized modules, `/` is the module chooser.

## Server sequence

1. Zod-validate email + password
2. Supabase `signInWithPassword`
3. Load application user (`auth.uid()`)
4. Verify ACTIVE status
5. Resolve authorized modules + best held role per module (server-side)
6. Apply deterministic landing policy (GSA / single / multi / pending / deep link)
7. Audit `AUTH_LOGIN`
8. Redirect

Never trust browser-supplied user ids, permission lists, scopes, or `requestedRole`.
