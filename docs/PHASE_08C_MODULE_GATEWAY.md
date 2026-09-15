# Phase 8C — College OS Module Gateway & Module Boundaries

Attendance, Admissions workflow, and Placement workflow were **not** started.

This phase splits the product into three modules inside the existing ISSM College OS application.

## What shipped

- `/` is the College OS module gateway (Academic Operations, Admissions, Placements).
- Module logins at `/academics/login`, `/admissions/login`, `/placements/login` reuse Phase 2 Supabase Auth.
- `user_module_access` stores explicit module grants. Existing users are backfilled with **ACADEMICS only**. Super Admin is not auto-granted Admissions or Placements.
- Academic pages are addressed as `/academics/super-admin`, `/academics/coordinator`, `/academics/faculty`, `/academics/student`. Legacy URLs redirect. Notification CTAs resolve into the Academic namespace (example: `/academics/student/timetable`).
- `/admissions/dashboard` and `/placements/dashboard` are protected shells: “module is being developed.”
- Authenticated users with more than one grant see **Switch Module**. Unauthorized module URLs show a denied page, not a silent hop into another module.

## What did not ship

- Attendance
- Admissions leads/applications/selection
- Placement drives/offers
- Duplicate Auth stacks
- Duplicate student master tables
- Automatic all-module access for every administrator

## Migration

New file only:

`supabase/migrations/20260915160000_phase08c_module_gateway.sql`

Phase 2–8B SQL files were not edited.

## Tests added

- MOD-01 … MOD-14 (gateway, logins, shared Auth, isolation, switcher, redirects, CTAs, recovery, identity)
- SEC-MOD-01 … SEC-MOD-04 (URL bypass, self-assignment, student elevation, secret key)

## Next phase (not started)

Academic developer → Phase 9 Attendance, **after approval**.
