# ISSM College OS

Academic Operations V1 for ISSM College.

This is not a generic ERP. Each signed-in user sees only the academic work they are authorized to do.

**New to this repo?** Start here: [`docs/TEAM_GUIDE.md`](docs/TEAM_GUIDE.md). That page is written for the three-person team (clone, branch, pull request, what not to commit).

## Current phase

**Phase 8D — Multi-developer Git and Vercel workflow**

ISSM College OS is one application with three product modules: Academic Operations, Admissions, and Placements. They share one Supabase project, one Auth system, and one student identity.

Work on `feature/academics`, `feature/admissions`, or `feature/placements`. Open a pull request into `main`. Do not develop features on `main`.

ISSM College OS is one application with three product modules: Academic Operations, Admissions, and Placements. They share one Supabase project, one Auth system, and one student identity.

Open [http://localhost:3000](http://localhost:3000) to choose a module. Academic work lives under `/academics`. Admissions and Placements currently expose a protected shell only.

Attendance, assessments, marks, and documents are not built yet. Email remains disabled until DEC-08. WhatsApp is not implemented.

The application uses Supabase's current API-key model:

- Browser and authenticated server clients: `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (RLS stays on)
- Privileged server client: `SUPABASE_SECRET_KEY` (bypasses RLS; `server-only`)

This repository is linked to a **development** Supabase Free-tier project only. It is not production.

## Architecture

- Next.js App Router + TypeScript
- Tailwind CSS + shadcn/ui
- Supabase Auth, PostgreSQL, and Row Level Security
- Server Actions with session-scoped Supabase clients
- Privileged client only for provisioning, jobs, imports, audit, email worker, and webhooks
- Zod validation
- Vitest + Playwright
- Vercel hosting target
- Resend adapter present; live send stays disabled until separately requested

## Local setup

```bash
npm install
copy .env.example .env.local
```

Fill `.env.local` with a **development** Supabase project using the current key names. Do not paste secrets into chat, Git, or README.

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push --dry-run
npx supabase db push
npm run provision:dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Do not apply `supabase/seed.sql` remotely. It contains no credentials; development identities are provisioned by `npm run provision:dev`.

## Environment variables

Browser-safe:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_APP_URL`

Server-only:

- `SUPABASE_SECRET_KEY`
- `RESEND_API_KEY`
- `EMAIL_FROM`
- `CRON_SECRET`
- `RESEND_WEBHOOK_SECRET`
- `EMAIL_WORKER_BATCH_SIZE` (optional, default 25)

Later Vercel production will need the same names. Resend values may remain unset until email is approved.

Never prefix server secrets with `NEXT_PUBLIC_`.

## Supabase migrations

Apply these files **in order** to a development project only, through migration history (`supabase db push`):

1. `supabase/migrations/20260912100000_phase02_foundation.sql`
2. `supabase/migrations/20260912160000_academic_masters.sql`
3. `supabase/migrations/20260912180000_student_faculty_management.sql`
4. `supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql`
5. `supabase/migrations/20260912210000_coordinator_faculty_selector.sql`
6. `supabase/migrations/20260912230000_timetable.sql`
7. `supabase/migrations/20260912240000_notification_email_engine.sql`
8. `supabase/migrations/20260912250000_atomic_timetable_notifications.sql`
9. `supabase/migrations/20260915120000_phase08b_inactive_session_rls.sql`
10. `supabase/migrations/20260915130000_phase08b_login_inactive_status.sql`
11. `supabase/migrations/20260915140000_phase08b_security_advisor.sql`
12. `supabase/migrations/20260915160000_phase08c_module_gateway.sql`

Do not recreate tables in the Dashboard Table Editor.

Then provision development identities using `docs/TEST_IDENTITIES.md`. There is no public registration.

## Commands

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run check:bundle-secrets
npm run test:e2e
npm run provision:dev
```

## Security principles

- Student identity comes from the session, never from a browser-supplied id.
- Faculty access comes from assignments, not hidden buttons.
- Coordinator access is scoped.
- Files will be private.
- Email failure must never roll back a saved academic record (Phase 8).
- Secrets stay on the server.
- The secret key must never appear in the client bundle.

## Documentation

- `docs/SECURITY_ARCHITECTURE.md`
- `docs/PHASE_02_FOUNDATION.md`
- `docs/SUPER_ADMIN_PROVISIONING.md`
- `docs/TEST_IDENTITIES.md`
- `docs/PHASE_03_ACADEMIC_MASTERS.md`
- `docs/PHASE_04_STUDENT_FACULTY_MANAGEMENT.md`
- `docs/PHASE_05_ACADEMIC_MAPPING.md`
- `docs/PHASE_06_ROLE_DASHBOARDS.md`
- `docs/PHASE_07_TIMETABLE.md`
- `docs/PHASE_08_NOTIFICATION_EMAIL_ENGINE.md`
- `docs/PHASE_08B_SUPABASE_CONNECTION.md`
- `docs/PHASE_08C_MODULE_GATEWAY.md`
- `docs/MODULE_ARCHITECTURE.md`
- `docs/DEVELOPER_WORKFLOW.md`
- `docs/BRANCH_STRATEGY.md`
- `docs/VERCEL_PREVIEW_WORKFLOW.md`
- `docs/DATABASE_MIGRATION_RULES.md`
- `docs/TEAM_GUIDE.md`
