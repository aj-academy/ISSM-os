# ISSM College OS — Security Architecture

Phase 2 foundation. Academic module tables are not present yet.

## Authentication

- Provider: Supabase Auth.
- Login identity: official email + password.
- Application `users.id` equals `auth.users.id`.
- No public self-registration.
- Roles are never chosen by the user.
- The signup trigger creates an application user row only. It does not assign a role.
- Disabled and suspended users are signed out and denied protected routes.
- `src/proxy.ts` refreshes the Supabase session and blocks unauthenticated access to role dashboards.

## Authorization

Server helpers:

- `requireAuthenticatedUser()`
- `requireActiveUser()`
- `requireRole()`
- `requireSuperAdmin()`
- `guardRoleRoute()`

Protected dashboards are denied by **server role checks**, not by hiding navigation.

Faculty mapping helpers are in Phase 5. Phase 6 dashboards query through role-specific server services. Coordinators do not have unrestricted `SELECT` on `faculty_profiles`; they use `list_faculty_mapping_options()`. Phase 7 timetable is authorized from ACTIVE `faculty_assignments`; students see only PUBLISHED entries that match their ACTIVE enrolment. Phase 8 notifications are own-inbox only. `email_deliveries` is Super Admin select plus service-role worker/webhook. `timetable_recipient_user_ids` EXECUTE is revoked from authenticated users (Phase 8 OPTION A). Phase 8A timetable publish/update/cancel/reschedule/archive-of-published use authenticated-session SECURITY DEFINER RPCs that authorize internally; they do not use the service-role client. Audit for those actions is written inside the same transaction.

## Clients

| Client | Location | Key | RLS |
|---|---|---|---|
| Browser | `src/lib/supabase/browser-client.ts` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes — RLS remains responsible for row access |
| Authenticated server | `src/server/db/authenticated-client.ts` | publishable key + user session cookie | Yes — default for student/faculty/coordinator CRUD |
| Privileged server | `src/server/db/service-role-client.ts` | `SUPABASE_SECRET_KEY` | Bypassed |

The privileged client imports `server-only`. Use it only after explicit authorization for provisioning, audit writes, jobs, email worker/webhook, and later imports. Never put `SUPABASE_SECRET_KEY` in a `NEXT_PUBLIC_*` variable.

Never put `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRON_SECRET`, `RESEND_WEBHOOK_SECRET`, `SMTP_PASSWORD`, or `SMTP_USER` in `NEXT_PUBLIC_*`.

The current key model is publishable + secret. Legacy `anon` / `service_role` JWT env names are not used.

## RLS

Every Phase 2 table has RLS enabled and forced.

Phase 2 default:

- Students, faculty, and coordinators can read their own `users` row only while `users.status = ACTIVE`.
- Super Admin can read institution users.
- Inactive Auth sessions cannot use `current_student_profile_id` / `current_faculty_profile_id` (Phase 8B).
- Authenticated users cannot insert, update, or delete roles, scopes, settings, or audit logs through the Data API.
- Audit logs are append-only from the service-role writer.

Academic scoped policies will be added when masters and mappings exist.

## Role model

Frozen V1 roles:

- `SUPER_ADMIN`
- `FACULTY_COORDINATOR`
- `FACULTY`
- `STUDENT`

A user may hold Faculty and Faculty Coordinator together. Coordinator scopes live in `user_role_scopes`. Academic foreign keys are added in Phase 3 — the columns exist now without fake IDs.

## Private data principles

- Student A must never read Student B.
- Faculty access comes from active assignments (Phase 5).
- Coordinator access is scoped, not institution-wide. Dashboard counts follow the same scope.
- Frontend menus are not security.

## Audit

`audit_logs` stores actor, role, action, entity, optional before/after JSON, reason, and metadata.

Never store passwords, tokens, keys, or file contents. Login and logout write audit events when the service role is configured.

## Future student/faculty scope

- One `student_profiles.id` will remain stable across semester changes.
- `student_academic_enrolments` will hold history.
- `faculty_assignments` will become the faculty authorization source.

## File security (later)

Phase 12 will create a **private** `academic-private` bucket. No public academic files. Downloads will use short-lived signed URLs after authorization.

## Email

Phase 8 owns the notification engine. The application record is committed before any provider send. Email failure must not roll back timetable or in-app notifications.

`/api/internal/email-worker` requires `CRON_SECRET`. `/api/webhooks/resend` rejects unverified signatures. Missing Resend credentials fail closed and do not send.

Default `email.events` policy is disabled (DEC-08 unresolved). WhatsApp is not implemented (DEC-09).

## Admissions intake worker

`/api/internal/admissions-intake-worker` (POST, GET allowed for cron) reuses the same `CRON_SECRET` check as the email worker: `Authorization: Bearer <CRON_SECRET>` only, compared in constant time; the secret is never read from the URL. Missing, short (< 16 chars) or wrong secrets return 401. Each call runs one bounded pass (25 receipts) over RECEIVED (> 60 s old), FAILED / PROVIDER_ERROR / RATE_LIMITED below the automatic attempt cap, and stale PROCESSING receipts (abandoned after 180 s). It does **not** send vendor acknowledgement emails — that is `/api/internal/admissions-vendor-ack-worker` (same auth, separately gated). Partner sync also performs one awaited reclaim for retryable temporary failures so recovery is not solely dependent on the cron cadence.

Scheduling is external, like the email worker (no scheduler ships in the repo). Configure the platform scheduler (e.g. Vercel Cron or any HTTPS cron) to call the route every 5 minutes with the bearer header. Operator-only states (AUTH_ERROR, PERMANENT_FAILURE, INVALID awaiting mapping) are never picked automatically; retry them from the Intake Monitor.

## Secrets

Copy `.env.example` to `.env.local`. Never commit secrets. Production accounts should be owned by the college.

Current development infrastructure is a **Supabase Free-tier development project**. Application code must not depend on Free-plan limits. The same schema is expected to be upgraded later without a key-model rewrite.

Free tier must not be treated as production-grade automated backup. Git retains migration history. Paid-plan backup capability must be confirmed before go-live.
