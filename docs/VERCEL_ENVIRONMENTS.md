# Vercel environments

## Current policy

| Setting | Value |
|---|---|
| Production branch (documented default) | `main` |
| Option A hold branch (dashboard switch; owner approval) | `release/production-hold` |
| Preview deployments | **Selective** via `vercel.json` → `scripts/vercel-ignore-build.mjs` |
| Vercel projects | **One** project for ISSM College OS |
| Production Supabase project | `ulfpefapjpglqrqbmgxp` |
| QA / Preview Supabase project (expected) | `wfjfqrhrvfxhtehipnwv` |

Ignored Build Step exits `1` (build) for `main`, `release/production-hold` (Option A emergency/hotfix path), `feature/issm-institutional-branding` (temporary branding acceptance), `cursor/admissions-ui-ux-reconstruction-*`, and Preview-only allowlists for `integration/admissions-premium-ui-qa` (#310), `integration/pre-handover-mobile-pwa`, `fix/nextjs-security-oct2026`, `feature/email-integration-completion`, `feature/website-crm-integration-completion`, `fix/application-wide-auth-email-reliability` (PR #334 Auth email QA), `feature/admissions-whatsapp-cloud-api-complete`, `perf/issm-navigation-filters-20261113` (PR #339 navigation/filter performance QA), and `perf/issm-performance-integration-phase4-20261113` (Phase 4 performance stack integration rehearsal). All other branches exit `0` (skip). Do not broadly re-enable every feature preview.

**Option A note:** Allowlisting `release/production-hold` in the ignore script does **not** by itself protect Production. An owner must still set Vercel **Settings → Git → Production Branch** to `release/production-hold` (pinned to the current live SHA) before merging large `main` changes such as PR #310. Confirm Preview env vars use QA Supabase only.

Preview env vars must target QA Supabase `wfjfqrhrvfxhtehipnwv` only. Never point Preview at Production `ulfpefapjpglqrqbmgxp`. On Preview, `resolveAppUrl()` refuses the Production hostname and fails closed when no safe deployment origin exists.

Do not create separate Vercel projects per module.

## Supabase isolation

| Ref | Role |
|---|---|
| `ulfpefapjpglqrqbmgxp` | Production only |
| `wfjfqrhrvfxhtehipnwv` | QA / approved Preview only |

`NEXT_PUBLIC_SUPABASE_*` must **not** remain shared across Production+Preview.  
Code guard: `src/lib/env/supabase-deployment-isolation.ts`, `npm run check:supabase-isolation`, checklist in [`docs/audits/supabase-preview-isolation-checklist.md`](audits/supabase-preview-isolation-checklist.md).

## Required environment variables

### Browser-safe (`NEXT_PUBLIC_*`)

| Name | Production note |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` — Production scope **only** for `ulfpef…` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key — same scope discipline |
| `NEXT_PUBLIC_APP_URL` | **Must** be the production site origin (e.g. `https://<your-domain>`). Do **not** leave `http://localhost:3000` in Vercel Production. |
| `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF` | Optional on Production; **required** on approved QA Preview (`wfjfqr…`) |

### Server-only (never `NEXT_PUBLIC_`)

| Name | Production note |
|---|---|
| `SUPABASE_SECRET_KEY` | Secret / service-role key — server only; Production scope only for Production project |
| `ISSM_EXPECTED_SUPABASE_REF` | Preview: must be `wfjfqrhrvfxhtehipnwv`. Production: optional `ulfpefapjpglqrqbmgxp` |
| `CRON_SECRET` | Optional until email worker is enabled (≥16 chars) |
| `EMAIL_PROVIDER` | `resend` (default) or `smtp`. Missing → Resend behavior. |
| `EMAIL_FROM` | Required for either provider when sending |
| `EMAIL_WORKER_BATCH_SIZE` | Optional; default 25 (max 50) |

#### When `EMAIL_PROVIDER=resend` (or unset)

| Name | Production note |
|---|---|
| `RESEND_API_KEY` | Required to send; leave empty until email sending is approved |
| `RESEND_WEBHOOK_SECRET` | Optional; required for Resend delivery webhooks |

#### When `EMAIL_PROVIDER=smtp` (Google Workspace / Gmail App Password or generic SMTP)

| Name | Production note |
|---|---|
| `SMTP_HOST` | e.g. `smtp.gmail.com` |
| `SMTP_PORT` | e.g. `465` |
| `SMTP_SECURE` | `true` / `false` (Gmail 465 → `true`) |
| `SMTP_USER` | Google account email |
| `SMTP_PASSWORD` | Google App Password (never commit; never `NEXT_PUBLIC_*`) |

SMTP/Gmail acceptance marks the attempt **SENT** when the SMTP server accepts the message. It does **not** receive Resend-style delivery webhooks, so do not expect **DELIVERED** unless a real delivery signal exists. Resend webhook behavior is unchanged when using Resend.

## Local development

Copy `.env.example` → `.env.local`. Local `NEXT_PUBLIC_APP_URL=http://localhost:3000` is correct on a laptop.

On Vercel, `resolveAppUrl()` refuses to keep a localhost APP_URL when `VERCEL=1` and falls back to `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`. Still set `NEXT_PUBLIC_APP_URL` explicitly in Production so password-reset emails and docs stay deterministic.

## Build / CI

GitHub Actions PR checks run lint, typecheck, unit tests, build, and `npm run check:bundle-secrets` **without** production secrets.

After each production deploy, confirm privileged secrets are absent from `.next/static` (CI or local `npm run check:bundle-secrets`).

## Related

- [`VERCEL_PREVIEW_WORKFLOW.md`](VERCEL_PREVIEW_WORKFLOW.md) — historical preview guidance (previews currently disabled)
- [`SUPABASE_AUTH_DEPLOYMENT.md`](SUPABASE_AUTH_DEPLOYMENT.md)
- [`SECURITY_RUNTIME.md`](SECURITY_RUNTIME.md)
