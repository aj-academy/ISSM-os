# Gate 5.1 — Deployment isolation proposal (not applied)

## Current evidence

- `vercel.json` → `"ignoreCommand": "node scripts/vercel-ignore-build.mjs"`
- Ignore script exits **1 (build)** when `VERCEL_GIT_COMMIT_REF === "main"`
- `docs/VERCEL_ENVIRONMENTS.md`: Production branch = `main`; **one** Vercel project
- Therefore: **merging any PR into `main` triggers Production deployment**

## Risk

Premium UI PRs (#302–#310) cannot be safely merged while Production must stay on the current release.

## Proposed isolation options (owner chooses; do not implement without approval)

### Option A — Temporary Production hold (lowest code change, operational)

1. In Vercel project settings, disable Production auto-deploy for `main` **or** change Production branch to a hold ref (e.g. `release/production-hold`) that already points at current Production SHA.
2. Merge #310 into `main` (CI only / preview as allowed).
3. Re-point Production branch to `main` (or re-enable auto-deploy) only after QA Gate acceptance + explicit deploy approval.

### Option B — Ignore-build gate for Production env (repo change)

Change `scripts/vercel-ignore-build.mjs` so Production (`VERCEL_ENV=production`) builds only when an explicit env var is set (e.g. `ALLOW_PRODUCTION_BUILD=1`), while preview policy stays selective. Requires Vercel project env + separate approval to flip the flag for a cutover deploy.

### Option C — Dual project (strongest isolation, highest ops cost)

Create a dedicated Production Vercel project vs Preview/QA project. Not preferred by current `VERCEL_ENVIRONMENTS.md` policy (“Do not create separate Vercel projects per module”) unless owner overrides.

## Recommended

**Option A** for the #310 cutover window, then restore Production auto-deploy on `main`.

## Explicitly out of scope for Gate 5.1

- No live Vercel setting changes
- No PR merges
- No Production Supabase changes
