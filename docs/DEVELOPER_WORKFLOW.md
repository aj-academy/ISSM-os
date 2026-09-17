# Developer workflow — three parallel owners

ISSM College OS is **one** Git repo, **one** Next.js app, and **one** Supabase project (development today). Three people work in parallel.

Read these in this order:

1. [`docs/TEAM_GUIDE.md`](TEAM_GUIDE.md) — clone, first run, what not to commit
2. [`docs/MODULE_ARCHITECTURE.md`](MODULE_ARCHITECTURE.md) — three modules, one identity
3. [`docs/LOGIN_ARCHITECTURE.md`](LOGIN_ARCHITECTURE.md) — module login + requested role
4. [`docs/DEVELOPMENT_IDENTITIES.md`](DEVELOPMENT_IDENTITIES.md) — DEV_* vs SECURITY_E2E_* (no passwords)
5. [`docs/BRANCH_STRATEGY.md`](BRANCH_STRATEGY.md) — `main` vs module branches
6. [`docs/DATABASE_MIGRATION_RULES.md`](DATABASE_MIGRATION_RULES.md) — timestamps, immutable history
7. [`docs/VERCEL_PREVIEW_WORKFLOW.md`](VERCEL_PREVIEW_WORKFLOW.md) — one Vercel project, preview vs production

Do not develop features on `main`. Do not force-push `main`. Do not start Attendance until the manager approves it.

## Module branches

| Owner | Branch | Work |
|---|---|---|
| Academics | `feature/academics` | `/academics`, Academic services, tests, migrations |
| Admissions | `feature/admissions` | `/admissions` only |
| Placements | `feature/placements` | `/placements` only |

If `git status` is not clean, do not switch branches.

```bash
git checkout main
git pull origin main
git checkout feature/academics    # or admissions / placements
git merge main
```

Push the feature branch. Open a pull request **into `main`**. Fill `.github/PULL_REQUEST_TEMPLATE.md`. If you touched shared infrastructure, tick **Shared** and name the files.

## Shared infrastructure (PR must say so)

authentication, users, module access, student identity, `src/proxy.ts`, `/` gateway, audit, shared notifications, Supabase clients, global layouts, shared DB helpers, `package-lock.json`, `next.config.ts`

### Shared auth ownership

Global Super Admin, Module Admin, session loading, login landing, and `src/server/authz/*` are **shared**. Module owners must not invent parallel privilege checks or weaken RLS. See:

- [`docs/AUTHORIZATION_ARCHITECTURE.md`](AUTHORIZATION_ARCHITECTURE.md)
- [`docs/GLOBAL_SUPER_ADMIN.md`](GLOBAL_SUPER_ADMIN.md)
- [`docs/MODULE_ADMIN_MODEL.md`](MODULE_ADMIN_MODEL.md)
- [`docs/ROLE_MIGRATION.md`](ROLE_MIGRATION.md)

## Quality gates

On the feature branch, before you ask for review:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run check:bundle-secrets
```

Module-specific tests first is fine while you work. Full regression (including Playwright for auth / RLS / UI you changed) before merge to `main`.

GitHub Actions (`.github/workflows/pr-checks.yml`) runs the same gates **without production secrets**. Live Supabase tests skip when identities are not in CI. Do not add production keys to GitHub Actions.

Optional locally if you changed screens:

```bash
npm run test:e2e
```

## npm / lockfile

Use Node 22 and npm 10.x for `npm ci` on a clean machine. Do not hand-edit `package-lock.json`. Do not commit `.env.local`.
