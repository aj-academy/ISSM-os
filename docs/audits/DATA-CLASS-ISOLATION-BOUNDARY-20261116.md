# REAL/TEST isolation boundary (2026-11-16)

**Status:** Partial. Not complete application isolation.  
**Migrations prepared, not applied** to Production or shared QA.

## Enforced after migration `20261116190000`

| Surface | Mechanism |
|---------|-----------|
| `public.users` | Restrictive RLS: cross-class `SELECT` denied except self |
| `public.student_profiles` | Restrictive RLS via owning `users.data_class` |
| `public.faculty_profiles` | Restrictive RLS via owning `users.data_class` |
| GSA directory / user KPIs | App filter excludes `@issm.test` (exclusion only; not the authority) |
| Server helper | `assertSameDataClass` — not wired through every service-role caller |

`current_app_user_data_class()` is security definer and reads `users.data_class`. Clients cannot set that column (`users_guard_data_class`).

## Stopped — these tables have no authoritative scope column

Service role bypasses RLS on all of them. A `created_by` join would miss null creators and shared rows, so no half-policy was added.

- Admissions: `admission_leads`, `admission_applications`, `admission_applicants`, communications, intake events (only `is_test` on intake receipts)
- Academics: enrolments, attendance, assessment questions, marks, timetables, announcements
- Placements: drives, companies, registrations, interviews, offers, joinings, `placement_student_identities`
- HR / vendor / finance / payments
- Notifications, email queue, WhatsApp, reports, exports, search indexes
- Storage objects and background jobs

Developer-created rows in those tables still share the real tables. Email filtering does not hide them.

## Service role

`createServiceRoleClient` bypasses the new restrictive policies. Call sites were not all wrapped. Cross-scope writes through service role remain possible until each caller checks `assertSameDataClass`.
