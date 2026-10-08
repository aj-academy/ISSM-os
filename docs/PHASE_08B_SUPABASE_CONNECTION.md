# Phase 8B — Supabase Connection & Live Security Validation

This is **DEVELOPMENT** infrastructure on the **Supabase Free plan**. It is not production.

Do not treat Free-tier automated backups as production-grade. Git retains migration history. Paid-plan backup capability must be confirmed/enabled before go-live.

Application code does not depend on Free-plan limits. Upgrading the same project later must not require a schema rewrite merely because billing changes.

Attendance was not started.

## Key architecture

Preferred environment names:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
- `SUPABASE_SECRET_KEY` (`sb_secret_...`, server-only)
- `NEXT_PUBLIC_APP_URL`

Legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are not required and are not the preferred architecture.

| Client | Key | RLS |
|---|---|---|
| Browser | publishable | On |
| Authenticated Next.js server | publishable + session cookie | On |
| Privileged server helper | secret | Bypassed |

The privileged helper stays in `src/server/db/service-role-client.ts`, imports `server-only`, and is limited to Auth Admin, provisioning, imports, audit, email worker, and webhooks.

## Git safety

`.env.local` is gitignored. Do not commit secrets, database passwords, or access tokens.

If a real secret is found in tracked source: stop, rotate, and treat it as `POTENTIAL SECRET EXPOSURE`.

## Migrations

Source of truth is `supabase/migrations/`. Do not recreate tables in the Dashboard Table Editor.

Order:

1. Phase 2 foundation
2. Phase 3 academic masters
3. Phase 4 student/faculty management
4. Phase 5 enrolments/assignments
5. Phase 6 coordinator faculty-selector hardening
6. Phase 7 timetable
7. Phase 8 notification/email engine
8. Phase 8A atomic timetable notifications
9. Phase 8B inactive-session RLS hardening (`20260915120000_phase08b_inactive_session_rls.sql`)

`supabase/seed.sql` is a comment-only stub. Do not run `--include-seed`.

## Development identities

Labels only (passwords stay in `.env.local`, never in Git):

- superAdmin
- coordinatorProgrammeA
- coordinatorProgrammeB
- facultyA
- facultyB
- studentA
- studentB
- inactiveStudent

Academic fixtures are marked TEST data (`TEST_PROGRAMME_A`, `TEST_PROGRAMME_B`, matching batches/sections/subjects). They are not approved ISSM academic masters.

Provision with `npm run provision:dev` after migrations are applied. The script writes E2E credential names into `.env.local` without printing passwords.

## Email

`email.events` remains disabled. Resend is not configured in this phase. No email is sent to test or real students.

## Later Vercel environment names

Do not deploy production as part of this phase. Later production will need:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `NEXT_PUBLIC_APP_URL`
- `CRON_SECRET`
- `EMAIL_PROVIDER` (`resend` default, or `smtp`)
- `RESEND_API_KEY` / `RESEND_WEBHOOK_SECRET` (when using Resend)
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` (when using SMTP)
- `EMAIL_FROM`

Never print those values. Resend values may remain unset.

## Live validation

Live RLS, Auth, RPC, constraint, atomicity, and authenticated Playwright tests run only when `.env.local` contains the development URL, publishable key, secret key, and E2E identity variables.

**Current local status:** `.env.local` exists and is gitignored, but the required key variables are still empty. The repository is not yet linked. `supabase login` has not been completed in this environment. Live suites therefore remain skipped rather than executed against PostgreSQL.

After keys are present locally (do not paste them into chat):

1. `npx supabase login`
2. `npx supabase link --project-ref <PROJECT_REF>`
3. `npx supabase db push --dry-run`
4. `npx supabase db push` (do not `--include-seed`)
5. `npm run provision:dev`
6. Re-run live Vitest and authenticated Playwright

Security Advisor: after the project is linked, review **Database → Advisors → Security Advisor** in the Supabase Dashboard. Do not dismiss warnings without explanation.

## Next phase

Phase 9 — Attendance remains **blocked** until DEC-03 and DEC-04 are formally frozen.
