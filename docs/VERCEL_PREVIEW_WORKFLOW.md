# Vercel preview workflow

Preferred hosting:

- **One** Vercel project (`issm-os` → `https://issm-os.vercel.app`)
- **One** production deployment from `main`
- **Selective** Preview deployments via `scripts/vercel-ignore-build.mjs` (most branches skipped)

## Shared-scope risk (current dashboard state)

`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` have been scoped **Production, Preview**. That means a Preview build without branch overrides inherits the Production Supabase project (`ulfpefapjpglqrqbmgxp`).

**Required operator fix:** Production-only scope for those keys; QA-only overrides for any approved Preview branch. See [`docs/audits/supabase-preview-isolation-checklist.md`](audits/supabase-preview-isolation-checklist.md).

## Code fail-closed guard

Even before dashboard scopes are fixed, this app refuses to initialize Supabase clients when:

- `VERCEL_ENV=preview` (or inlined `ISSM_DEPLOYMENT_SURFACE=preview`) and the URL is Production
- Preview is missing `ISSM_EXPECTED_SUPABASE_REF=wfjfqrhrvfxhtehipnwv`
- Production URL points at QA
- Local process uses Production URL without an explicit expected Production ref

Build: `node scripts/check-supabase-deployment-isolation.mjs` (also first step of `npm run build`).  
Runtime: `src/instrumentation.ts` + every Supabase client factory.

There is **no** generic Preview→Production bypass.

## Expected mapping (after scope split)

| Git / surface | Supabase |
|---|---|
| Production (`main`) | `ulfpefapjpglqrqbmgxp` only |
| Approved QA Preview branch | `wfjfqrhrvfxhtehipnwv` only + `ISSM_EXPECTED_SUPABASE_REF` |
| Local WhatsApp QA worktree | QA via `.env.local` / `.env.storage-qa.local` |
| Unconfigured Preview | Ignore-build skip **or** fail closed if built |

Do **not** connect preview branches to production student data.

## Safe Preview branch configuration

1. Add **branch-scoped** Preview env vars for QA (URL, publishable, secret, expected ref, QA encryption key).
2. Only then add the branch to `scripts/vercel-ignore-build.mjs` allowlist.
3. Keep SSO deployment protection on Preview (`all_except_custom_domains`).
4. Do not add WhatsApp `feature/admissions-whatsapp-cloud-api-complete` to the allowlist until step 1 is done.

## Worker endpoint isolation

- GitHub `ADMISSIONS_APP_URL` must remain the Production origin for the scheduled worker.
- Preview must not steal the shared worker secret target.
- Manual QA worker invokes use the Preview/local origin + QA `CRON_SECRET` only.

## What may go in the browser

Only `NEXT_PUBLIC_*` (plus build-inlined non-secret `ISSM_DEPLOYMENT_SURFACE` / expected ref build mirror):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF` (project ref only)

## What must stay server-only

Never prefix these with `NEXT_PUBLIC_`. Never put them in client components.

- `SUPABASE_SECRET_KEY`
- `CRON_SECRET`
- `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`
- SMTP passwords, personal access tokens, Meta tokens, encryption keys

PR CI must not require production secrets. The GitHub Actions workflow runs lint/typecheck/unit/build/bundle secret scan with **no** production env.

After each production or preview build, `npm run check:bundle-secrets` confirms privileged key **names and values** did not leak into `.next/static`.
