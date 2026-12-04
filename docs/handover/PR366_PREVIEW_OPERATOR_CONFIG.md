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

**Resolved (2026-11-23):** branch `fix/handover-p0-lead-panel-scope` Preview now has the full QA override set (URL, publishable, secret, both expected refs). Redeploy `8aee890c` build log: `supabase-deployment-isolation: ok surface=preview ref=wfjfqrhrvfxhtehipnwv`. Authenticated Preview Admissions Admin login lands on QA workspace.

**Prior root cause:** incomplete branch overrides — URL alone is not enough. Default Preview publishable/secret still pointed at Production (`ulfpefapjpglqrqbmgxp`) while URL was QA.

## Live evidence (Nov 23)

- Owner session on `issm-os.vercel.app` was **Production** (logged in as DEV UI Admissions Admin).
- On PR Preview host `issm-os-git-fix-handover-p0-lead-pan-…vercel.app`, QA Auth identities that **PASS** against `wfjfqrhrvfxhtehipnwv` return **Invalid email or password** (server-side login; no browser `supabase.co` call).
- Vercel Env UI showed **incomplete** branch overrides for `fix/handover-p0-lead-panel-scope`:
  - Present: `NEXT_PUBLIC_SUPABASE_URL` (Preview + that branch).
  - Missing on that branch (only on `feature/admissions-rbac-*`): publishable key, secret key, `ISSM_EXPECTED_SUPABASE_REF`, `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF`.
- Opaque publishable/secret keys skip JWT↔URL pairing in the isolation guard — URL alone can be QA while keys fall back to a shared/Production Preview value.

## Exact Vercel UI changes (authorized operator)

Project: `issm-os` (ajacademys-projects)

1. Open **Settings → Environment Variables**.
2. For each Production Supabase variable currently scoped to **Production + Preview**, remove **Preview** from the scope (leave Production-only):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or anon key name used in the project)
   - `SUPABASE_SECRET_KEY`
3. Add **Preview-only** (or Preview + branch `fix/handover-p0-lead-panel-scope`) overrides pointing at QA ref `wfjfqrhrvfxhtehipnwv` — **all of these must share the same branch scope** (URL alone is not enough):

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
