# WhatsApp QA Preview — operator checklist (no deploy until verified)

**Branch:** `feature/admissions-whatsapp-cloud-api-complete` (Draft PR #325)  
**QA Supabase:** `wfjfqrhrvfxhtehipnwv`  
**Production Supabase (forbidden on Preview):** `ulfpefapjpglqrqbmgxp`  
**QA institution ID:** `6131c818-b55b-4ca1-9c48-0d885c32bc8d`  
**HEAD isolation fix:** includes `supabase-deployment-isolation.ts` + `.server.ts` (client/server split)

Do **not** copy Production env into Preview. Do **not** change GitHub `ADMISSIONS_APP_URL`.  
Do **not** enable journeys or `live_enabled`. Do **not** change Meta/BizMagnets until a public QA URL exists.

## 1. Vercel dashboard — branch-scoped Preview only

Create **Preview** env vars with Git branch = `feature/admissions-whatsapp-cloud-api-complete`:

| Variable | Required value class |
|----------|----------------------|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://wfjfqrhrvfxhtehipnwv.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | QA publishable/anon |
| `SUPABASE_SECRET_KEY` | QA service role |
| `ISSM_EXPECTED_SUPABASE_REF` | `wfjfqrhrvfxhtehipnwv` |
| `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF` | `wfjfqrhrvfxhtehipnwv` |
| `ADMISSIONS_SECRETS_ENCRYPTION_KEY` | **Existing QA** base64 32-byte key (same as local QA) |
| `CRON_SECRET` | QA-only (≥16 chars). Use generated gitignored `.local-preserve/qa-preview-cron-secret.local` — never Production |
| `NEXT_PUBLIC_APP_URL` | Set **after** first Preview URL is known (or update on second deploy) |

Optional later (not required to boot Preview): `ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST`.

**Do not set on this Preview:** Production Supabase URL/keys, Production encryption key, Production SMTP/Resend/payment/Meta tokens.

## 2. Split shared Production+Preview scopes (blocking)

Today `NEXT_PUBLIC_SUPABASE_URL` / `PUBLISHABLE_KEY` are often scoped **Production, Preview**. Before allowlisting this branch:

1. Make Production URL/key **Production-only**, **or**
2. Ensure this branch’s Preview overrides always win with QA values.

Code fail-closed: Preview + Production URL → build/runtime reject.

## 3. Ignore-build allowlist (code change — after env verified)

Smallest change to `scripts/vercel-ignore-build.mjs`:

```js
const whatsappQaPreview =
  vercelEnv === "preview" &&
  ref === "feature/admissions-whatsapp-cloud-api-complete";

process.exit(
  approvedBranch || integrationPreview || securityPreview || whatsappQaPreview ? 1 : 0,
);
```

**Do not push/allowlist until** section 1 vars are present for this branch and section 2 is safe.

## 4. Post-deploy verification (operator)

1. Build log: `supabase-deployment-isolation: ok surface=preview ref=wfjfqrhrvfxhtehipnwv`
2. Browser Network → only `wfjfqrhrvfxhtehipnwv.supabase.co`
3. Webhook path (after channel secrets + `enabled=true`, `live_enabled=false`):  
   `https://{preview-host}/api/webhooks/admissions/whatsapp/6131c818-b55b-4ca1-9c48-0d885c32bc8d`
4. Confirm GitHub workers still hit Production `ADMISSIONS_APP_URL` only

## 5. Channel state reminders

QA WhatsApp channel currently: `enabled=false`, `live_enabled=false`, no secrets/phone config.  
Webhook GET challenge needs `enabled=true` + `verify_token` **without** turning `live_enabled` on.
