# Supabase Preview / Production isolation checklist

**Status:** Code guard shipped on `feature/admissions-whatsapp-cloud-api-complete`.  
**Does not** change Vercel dashboard scopes by itself — operators must still split env scopes.

## Known project refs

| Environment | Supabase project ref |
|-------------|----------------------|
| Production  | `ulfpefapjpglqrqbmgxp` |
| QA          | `wfjfqrhrvfxhtehipnwv` |

## Current shared-scope risk

Vercel historically bound `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to **Production, Preview**. Any Preview that builds without a branch override can talk to Production via the browser anon/publishable client.

Mitigations in code (this branch):

1. **Build-time:** `npm run build` runs `scripts/check-supabase-deployment-isolation.mjs`
2. **Runtime startup:** `src/instrumentation.ts`
3. **Client factories:** browser, authenticated server, middleware refresh, auth callback, service-role

There is **no** Preview→Production override flag.

## Required Vercel scopes (operator — not applied by this PR)

### Production-only

- `NEXT_PUBLIC_SUPABASE_URL` → Production project
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` → Production
- `SUPABASE_SECRET_KEY` → Production
- Optional: `ISSM_EXPECTED_SUPABASE_REF=ulfpefapjpglqrqbmgxp`

Remove these from the shared **Preview** target.

### Approved QA Preview (branch-scoped only)

Only after a branch is intentionally allowlisted in `scripts/vercel-ignore-build.mjs`:

| Name | Value class |
|------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | QA `wfjfqr…` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | QA |
| `SUPABASE_SECRET_KEY` | QA |
| `ISSM_EXPECTED_SUPABASE_REF` | `wfjfqrhrvfxhtehipnwv` |
| `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF` | same (client checks) |
| `NEXT_PUBLIC_APP_URL` | that Preview URL |
| `ADMISSIONS_SECRETS_ENCRYPTION_KEY` | **QA-only** key |
| `CRON_SECRET` | QA-only (if Preview workers are ever invoked manually) |

Do **not** copy Production SMTP/Resend/Meta/payment secrets into Preview.

### Unconfigured Preview branches

Prefer keep **Ignored Build Step** skip. If a build runs without QA overrides, isolation fails closed.

## Build-time validation

```bash
npm run check:supabase-isolation
# also runs automatically as the first step of npm run build
```

Empty `NEXT_PUBLIC_SUPABASE_URL` → skip (CI without secrets).  
`VERCEL_ENV=preview` + Production URL → **fail**.

## Worker endpoint isolation

GitHub Actions `admissions-workers.yml` uses `ADMISSIONS_APP_URL` + `CRON_SECRET`.

- Production schedule must target Production origin only.
- Never point the shared repo secret at a Preview URL.
- Preview WhatsApp tests use local/manual invoke with QA credentials only.

## Verify no Production Supabase requests from Preview

1. Confirm Preview env URL host contains `wfjfqrhrvfxhtehipnwv` only.
2. Open Preview → DevTools Network → filter `supabase.co` → host must be QA.
3. Confirm build log line: `supabase-deployment-isolation: ok surface=preview ref=wfjfqrhrvfxhtehipnwv`
4. Confirm Production deploy still: `surface=production ref=ulfpefapjpglqrqbmgxp`

## JWT key pairing honesty

When anon/service keys are Supabase JWTs, the guard compares unsigned payload `ref` to the URL ref.  
Opaque non-JWT keys **cannot** be statically paired — the guard does not invent that guarantee; URL + expected-ref rules still apply.

## WhatsApp feature branch

Do **not** add `feature/admissions-whatsapp-cloud-api-complete` to the Vercel ignore-build allowlist until QA Preview scopes exist.
