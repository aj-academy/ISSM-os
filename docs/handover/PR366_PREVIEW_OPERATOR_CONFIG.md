# PR #366 — Vercel QA Preview operator configuration

**Do not change Production env scopes.**  
**Do not print or commit secrets.**

## Failure already observed

Deployments on `fix/handover-p0-lead-panel-scope` (including tip `23964bc` / `dpl_CEvTAb46nDZUCFSrGHP3roCAjtNa`) fail at:

```text
Running "node scripts/vercel-ignore-build.mjs"   ← allowlist OK (build proceeds)
npm run build
→ node scripts/check-supabase-deployment-isolation.mjs
Supabase isolation: Vercel Preview/Development cannot use the Production Supabase project.
```

**Not** an ignore-build defect. Preview inherits Production `NEXT_PUBLIC_SUPABASE_URL` (`ulfpefapjpglqrqbmgxp`). Guard is working as designed.

## Exact Vercel UI changes (authorized operator)

Project: `issm-os` (ajacademys-projects)

1. Open **Settings → Environment Variables**.
2. For each Production Supabase variable currently scoped to **Production + Preview**, remove **Preview** from the scope (leave Production-only):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or anon key name used in the project)
   - `SUPABASE_SECRET_KEY`
3. Add **Preview-only** (or Preview + branch `fix/handover-p0-lead-panel-scope`) overrides pointing at QA ref `wfjfqrhrvfxhtehipnwv`:

| Name | Scope | Value class |
|------|--------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Preview (branch) | QA project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Preview (branch) | QA publishable/anon |
| `SUPABASE_SECRET_KEY` | Preview (branch) | QA service role |
| `ISSM_EXPECTED_SUPABASE_REF` | Preview (branch) | `wfjfqrhrvfxhtehipnwv` |
| `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF` | Preview (branch) | `wfjfqrhrvfxhtehipnwv` |
| `NEXT_PUBLIC_APP_URL` | Preview (branch) | that deployment URL |
| `ADMISSIONS_SECRETS_ENCRYPTION_KEY` | Preview (branch) | **QA-only** key (never Production) |

4. Redeploy the PR Preview (empty commit or Vercel Redeploy).
5. Confirm build log contains:  
   `supabase-deployment-isolation: ok surface=preview ref=wfjfqrhrvfxhtehipnwv`
6. Sign in on Preview with a QA staff account and confirm Network calls go only to `wfjfqrhrvfxhtehipnwv.supabase.co`.

## Explicitly forbidden

- Pointing Preview at Production Supabase
- Editing Production-scoped values to “fix” Preview
- Copying Production SMTP / payment / Meta secrets into Preview
