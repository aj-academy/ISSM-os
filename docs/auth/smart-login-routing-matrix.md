# Smart login — routing matrix

Source of truth: `src/lib/auth/post-login-landing.ts` + `src/server/authz/post-login-landing.ts`.

## Inputs (server only)

| Input | Trusted? |
|---|---|
| Supabase Auth session | Yes |
| `users.status` | Yes |
| `user_roles` / `user_module_roles` / `user_module_access` / admissions memberships | Yes |
| Form `module` (SMART / GLOBAL / OS module) | Preference hint only |
| Form `next` | Candidate only after `safeAppPath` + authorization |
| Form `requestedRole` | **Ignored** |
| localStorage / editable cookies as grants | Never |

## Decision order

1. **GSA** → authorized deep link, else `/super-admin/dashboard`
2. **GLOBAL entry without GSA** → deny + sign out
3. **Authorized deep link** (`next` inside an authorized module) → that path
4. **Module login preference** (entry = OS module) → that module’s best workspace, else deny
5. **Exactly one destination** → that workspace
6. **Multiple destinations** → `/` (chooser of authorized modules only)
7. **Zero destinations** → `/access-pending`

## Role priority per module

Uses existing `loginRolesForModule` order (first held wins):

| Module | Priority (high → low) | Landing examples |
|---|---|---|
| Academics | MODULE_ADMIN → FACULTY_COORDINATOR → FACULTY → STUDENT | `/academics/admin`, `/coordinator`, `/faculty`, `/student` |
| Admissions | MODULE_ADMIN → ADMISSIONS_ADMIN → … staff roles | `/admissions/admin` or `/admissions/dashboard` |
| Placements | MODULE_ADMIN → PLACEMENT_COORDINATOR → STUDENT | `/placements/dashboard`, `/placements/my-drives` |

## Case coverage

| Case | Behavior |
|---|---|
| A GSA | `/super-admin/dashboard` (+ deep links) |
| B One module | Auto workspace for best held role |
| C Subordinate | Officer/faculty/coordinator/student landings — not admin shells unless held |
| D Multi-module | `/` chooser (no row-order pick; no preferred-landing table yet) |
| E Multi-campus | Existing campus selectors; no invented default expansion |
| F Disabled/revoked | Deny; clear message; no module workaround |
| G No assignments | `/access-pending` |
| H Invitation | Existing invite/reset flows unchanged |
| I Deep links | Kept when authorized; else ignored / denied by route guards |
| J Expired session | `proxy` → `loginPathForNext` + `next` |

## Open redirect protection

`safeAppPath` rejects non-absolute-app paths (`//…`, `https:…`, `\`). Malicious `next` cannot leave the app.
