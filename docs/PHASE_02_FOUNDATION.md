# Phase 2 — Project Foundation & Security

Implemented for ISSM College OS, Academic Operations V1.

## What this phase created

- Next.js App Router + TypeScript application at the ISSM repository root
- Tailwind CSS and shadcn/ui baseline components
- Environment validation and `.env.example`
- Supabase browser, authenticated-server, and service-role clients
- Foundation migration: institutions, users, roles, user_roles, user_role_scopes, app_settings, audit_logs
- Restrictive RLS from day one
- Login, forgot password, reset password, logout
- Next.js `src/proxy.ts` session refresh and unauthenticated dashboard denial
- Role-protected dashboard shells
- Shared errors, logger, Zod validation
- Vitest and Playwright security tests
- Super Admin provisioning template (no hardcoded credentials)

## What this phase did not create

- Academic masters
- Students / faculty modules
- Timetable, attendance, assessments, marks, documents
- Notification / email sending
- Public storage
- Admissions or placements

## Local commands

```bash
npm install
npm run lint
npm run typecheck
npm test
npm run build
npm run check:bundle-secrets
npm run test:e2e
```

## Next approved phase

Phase 3 — Academic Masters, after this phase is accepted.
