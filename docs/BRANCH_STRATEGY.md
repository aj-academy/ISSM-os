# Branch strategy

ISSM College OS is **one** Git repository. `main` is integration-ready code. Day-to-day work happens on module branches, then a pull request into `main`.

Do not force-push `main`.

## Current safety rule

If `git status` shows uncommitted files, **do not** `git checkout` another branch until that work is committed or stashed. Uncommitted files can be overwritten or mixed into the wrong branch.

## Target layout

```
main
  |
  +-- feature/academics
  +-- feature/admissions
  +-- feature/placements
```

| Branch | Owner | Primary work |
|---|---|---|
| `feature/academics` | Academics | `/academics`, Academic services, Academic tests, Academic migrations |
| `feature/admissions` | Admissions | `/admissions`, Admissions services, Admissions tests, Admissions migrations |
| `feature/placements` | Placements | `/placements`, Placement services, Placement tests, Placement migrations |

Short task branches off a module line are allowed (`feature/academics/timetable-label`). Open the PR into `main`.

## Start of day

```bash
git checkout main
git pull origin main
git checkout feature/academics   # or admissions / placements
git merge main                   # resolve conflicts locally before you keep coding
```

If the module branch does not exist yet:

```bash
git checkout main
git pull origin main
git checkout -b feature/academics
git push -u origin HEAD
```

## Before a pull request

1. Update your branch with latest `main` (`git merge main` or a local rebase — do not rewrite `main`).
2. Run the PR gates in [`docs/DEVELOPER_WORKFLOW.md`](DEVELOPER_WORKFLOW.md).
3. `git push -u origin HEAD`
4. Open a PR **into `main`**.
5. Do not merge if CI or required tests fail.

## Shared infrastructure

Treat these as shared. Name them in the PR template if you touch them:

- authentication and password reset
- `users`, roles, `user_module_access`
- student identity (`student_profiles`)
- `src/proxy.ts`
- root module gateway (`src/app/page.tsx`)
- audit
- shared notifications
- Supabase clients
- global layouts
- shared DB / RLS helpers
- `package.json` / `package-lock.json`
- `next.config.ts`

Do not silently change shared architecture to satisfy a module-only need. Coordinate first.

## High-conflict files

Talk before editing these at the same time:

- `package.json`, `package-lock.json`
- `next.config.ts`
- `src/proxy.ts`
- `src/server/auth/**`, `src/server/authz/**`
- `src/server/db/**`
- `src/app/layout.tsx`, `src/app/page.tsx`
- `supabase/migrations/**`

## CODEOWNERS

GitHub CODEOWNERS needs real GitHub usernames. Those handles are not recorded in this repository, so **no live `.github/CODEOWNERS` file is enabled**.

When the team lead has the three GitHub handles, copy [`docs/CODEOWNERS.template`](CODEOWNERS.template) to `.github/CODEOWNERS` and replace the placeholders. Do not commit `@example` or invented names — GitHub rejects invalid owners.
