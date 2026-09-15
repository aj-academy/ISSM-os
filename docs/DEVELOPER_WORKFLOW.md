# Developer workflow — three parallel owners

This repository is developed by three people in **one** Git repo, **one** Next.js app, and **one** Supabase project.

Read [`docs/MODULE_ARCHITECTURE.md`](MODULE_ARCHITECTURE.md) for product boundaries. This page is the working agreement.

## Recommended branches

Do not develop features directly on `main`.

| Owner | Branch |
|---|---|
| Academic Operations | `feature/academics` |
| Admissions | `feature/admissions` |
| Placements | `feature/placements` |

Short task branches off those lines are fine (`feature/academics/timetable-label`). Merge into `main` through a pull request.

If the current worktree is already on another branch with uncommitted work, do **not** force a branch switch. Finish or stash that work first.

## Daily rules

1. No direct feature development on `main`.
2. Each developer works in their own branch.
3. Commit small logical changes.
4. Pull latest `main` regularly (`git checkout main && git pull origin main`, then merge or rebase onto your branch).
5. Resolve conflicts before opening or updating the PR.
6. Open a pull request into `main`.
7. Run quality gates and test before merge.

```bash
git checkout main
git pull origin main
git checkout feature/academics   # or admissions / placements
git merge main                   # resolve conflicts locally
```

Do not force-push `main`. Do not rewrite another developer's already-merged commits.

## Ownership

### Academics owner

- Academic masters
- Students / faculty academic management
- Enrolments
- Faculty mapping
- Timetable
- Notifications currently attached to Academic events
- Attendance (not started — Phase 9, after approval)
- Assessments, marks, academic documents, academic reports (later Academic phases)

Routes: `/academics/...`

### Admissions owner

- Admissions module only
- Must not implement Academic or Placement business features
- Must not duplicate Auth, `users`, or `student_profiles`

Routes: `/admissions/...`

### Placements owner

- Placements module only
- Must not implement Academic or Admissions business features
- Must not duplicate Auth, `users`, or `student_profiles`

Routes: `/placements/...`

### Shared (coordinate before changing)

- Authentication and password reset
- `users`, roles, `user_module_access`
- Global middleware (`src/proxy.ts`)
- Shared student identity
- Audit infrastructure
- Notification infrastructure
- Root layout and `/` gateway
- Database helper functions / RLS helpers used by more than one module

## Migration coordination

Three developers will add files under `supabase/migrations/`.

**Merged historical migration files are immutable.** Fixes are **new** migrations. Never edit another developer's already-merged SQL file.

Before creating a migration:

1. Pull latest `main`.
2. List `supabase/migrations`.
3. Choose a filename timestamp **later than every existing file**, in UTC: `YYYYMMDDHHMMSS_descriptive_suffix.sql`.

Never reuse the same timestamp. Never submit two migrations that share `20260915160000` (or any other stamp).

Example:

```text
20260915160000_phase08c_module_gateway.sql
20260916093000_admissions_leads.sql
20260916104500_placements_companies.sql
```

If two people pick the same second, the later developer adds one minute (or more) and re-names **before** opening the PR.

Apply with `npx supabase db push` on the shared development project after the migration is reviewed. Do not recreate tables in the Dashboard Table Editor.

## npm / lockfile

Use the Node and npm versions in team chat (currently Node 22 + npm 10.x for `npm ci` on a clean machine). If `package-lock.json` drifts, regenerate it with that npm version — do not hand-edit the lockfile.

Do not commit `.env.local`.

## Quality gates before merge

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm run check:bundle-secrets
```

Live Supabase tests run as part of `npm test` when `.env.local` identities are present. Do not skip security tests that touch routes or module access you changed.
