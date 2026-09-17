# Vercel preview workflow

Preferred hosting:

- **One** Vercel project
- **One** production deployment from `main`
- **Preview deployments are currently disabled** (production `main` only)

When previews are re-enabled later, use branch previews for `feature/academics`, `feature/admissions`, and `feature/placements` against the **development** Supabase project — never production student data.

Do not create three production Vercel projects. This is still one Next.js application.

## Expected mapping

| Git branch | Preview |
|---|---|
| `main` | Production (when the team lead promotes this project) |
| `feature/academics` | Academics developer preview |
| `feature/admissions` | Admissions developer preview |
| `feature/placements` | Placements developer preview |

A pull request from any of those branches also gets a Vercel Preview URL.

This repository has no `vercel.json` override. Next.js App Router on Vercel uses the default build (`npm run build` / `next start`). That is enough for previews.

## Connect the project (team lead)

1. Import [aj-academy/ISSM-os](https://github.com/aj-academy/ISSM-os) into **one** Vercel project.
2. Set **Production Branch** to `main`.
3. Leave Preview Deployments enabled for other branches / PRs.
4. Do not point Preview at a production student database.

Until that import is confirmed in the Vercel dashboard, previews will not appear automatically. The Git layout still supports them.

## Environment groups

Separate **Production**, **Preview**, and **Development** in Vercel.

| Group | Purpose | Supabase |
|---|---|---|
| Development | `npm run dev` on a laptop (`.env.local`) | Current **development** project only |
| Preview | `feature/*` and PR deployments | Same **development** Supabase until a dedicated preview project exists |
| Production | `main` go-live (later) | A **future production** Supabase project — not the current Free-tier development database, and never production student data on preview |

Do **not** connect preview branches to production student data.

When Preview still uses development Supabase, TEST identities and TEST academic masters (`TEST_PA`, and so on) are acceptable. Real student records are not.

## What may go in the browser

Only `NEXT_PUBLIC_*`:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_APP_URL` (set to the deployment URL; for Preview, Vercel can supply the preview host)

## What must stay server-only

Never prefix these with `NEXT_PUBLIC_`. Never put them in client components.

- `SUPABASE_SECRET_KEY`
- `CRON_SECRET`
- `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`
- database passwords, personal access tokens

PR CI must not require production secrets. The GitHub Actions workflow in this repo runs lint, typecheck, unit tests, build, and the client bundle secret scan with **no** production env.

After each production or preview build, `npm run check:bundle-secrets` (CI) confirms privileged key **names and values** did not leak into `.next/static`.
