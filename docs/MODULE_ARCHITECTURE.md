# ISSM College OS — Module Architecture

ISSM College OS is **one** Next.js application, **one** Supabase project, **one** authentication system, and **one** stable user/student identity.

It is not three apps. Admissions, Academics, and Placements share Auth, `users`, and `student_profiles`. They must not create independent copies of the same person.

## Product modules

| Module | URL namespace | Status in this phase |
|---|---|---|
| Academic Operations | `/academics` | Existing Academic work, namespaced |
| Admissions | `/admissions` | Route boundary and shell only |
| Placements | `/placements` | Route boundary and shell only |

The root route `/` is the College OS module gateway. It shows three cards. It does not expose unfinished Attendance, assessments, marks, or other internal Academic screens.

## Shared authentication

All three modules use the same Supabase Auth implementation from Phase 2:

- `users`, `roles`, `user_roles`, session cookies
- password reset (`/forgot-password`, `/reset-password`)
- account status (`ACTIVE` / `INACTIVE` / `SUSPENDED`)
- audit actions `AUTH_LOGIN` / `AUTH_LOGOUT`

Preferred login entry points:

- `/academics/login`
- `/admissions/login`
- `/placements/login`

`/login` remains as a compatibility alias and redirects into the Academic login unless a `next` path belongs to another module.

Module login screens may differ in title. They all call `loginAction` → `supabase.auth.signInWithPassword`. There are no module-specific credential tables.

After sign-in the server reads `requestedModule` from the form, then checks `user_module_access`. A hidden form field is not authorization.

Password recovery is shared. Reset links keep `?module=` so the user can return to the module they started from.

## Module access

Table: `user_module_access`

Supported values: `ACADEMICS`, `ADMISSIONS`, `PLACEMENTS`.

A user may hold one, two, or all three. Super Admin is **not** auto-granted Admissions or Placements. Access stays explicit.

Academic authorization is still layered:

1. Module access (`ACADEMICS`)
2. Academic role (`SUPER_ADMIN`, `FACULTY_COORDINATOR`, `FACULTY`, `STUDENT`)
3. Academic scope / faculty assignment / student identity

Module access does not replace role or scope checks.

Typing `/placements/dashboard` does not admit an Academic-only user. The page calls `guardModuleRoute` on the server. RLS on `user_module_access` also blocks self-assignment.

## Routes

Public:

- `/` module gateway
- `/academics/login`, `/admissions/login`, `/placements/login`
- `/forgot-password`, `/reset-password`
- `/modules/denied`

Protected Academic (canonical):

- `/academics/dashboard` → role home
- `/academics/admin/...`
- `/academics/coordinator/...`
- `/academics/faculty/...`
- `/academics/student/...`

Protected shells (no business features yet):

- `/admissions/dashboard`
- `/placements/dashboard`

Legacy Academic URLs (`/coordinator`, `/faculty`, `/student`) redirect to the `/academics/...` equivalents. Academic Admin App Router files live under `academics-admin` and are rewritten from `/academics/admin`. `/academics/super-admin` redirects to `/academics/admin`. `/super-admin` is reserved for the global platform console.

## Shared student identity

- One Auth user: `auth.users` / `public.users`
- One student master: `student_profiles`
- Academic placement: `student_academic_enrolments`

Admissions may later own application/workflow rows. Placements may later own drive/outcome rows. Those rows must reference the same `student_profiles` (or `users`) id. Do not add `admissions_students` or `placement_students` master tables.

## Code ownership (current tree)

This repository does **not** require a giant folder move. Boundaries today:

| Area | Location |
|---|---|
| Shared Auth, session, module access | `src/server/auth`, `src/server/authz`, `src/lib/modules` |
| Shared DB clients, audit, env | `src/server/db`, `src/server/audit`, `src/lib/env` |
| Shared UI | `src/components` |
| Academic services | `src/server/services` (masters, people, timetable, notifications, email) |
| Academic pages | `src/app/(protected)/academics-admin`, `coordinator`, `faculty`, `student` (URLs under `/academics/...`) |
| Admissions shell | `src/app/(auth)/admissions`, `src/app/(protected)/admissions` |
| Placements shell | `src/app/(auth)/placements`, `src/app/(protected)/placements` |
| Gateway | `src/app/page.tsx` |

Future Academic/Admissions/Placements feature code should land under clear module folders without copying Auth or `student_profiles`.

## Shared-code change rule

Changes in these areas need coordination across all three developers:

- authentication and session middleware (`src/proxy.ts`)
- `users`, roles, module access
- global layouts
- shared student identity
- audit infrastructure
- notification infrastructure (currently attached to Academic events)
- database helper functions and RLS helpers
- root route `/`

## Switcher and denied access

Authenticated users with more than one module see **Switch Module**. Only authorized modules are linked.

If an authenticated user opens a module they cannot use, they see:

> You do not have access to this ISSM module.

with **Back to Module Selection**. The app does not silently send them into a different module.
