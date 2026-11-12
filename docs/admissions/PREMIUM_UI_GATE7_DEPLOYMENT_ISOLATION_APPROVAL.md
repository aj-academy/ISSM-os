# Gate 7 — Deployment isolation owner-approval package

**Status:** Proposal only. No Vercel settings changed. No merges.

## OPTION_A_EXPLAINED

Today:

1. One Vercel project serves Production + selective previews.
2. Production branch = `main` (`docs/VERCEL_ENVIRONMENTS.md`).
3. `vercel.json` → `ignoreCommand: node scripts/vercel-ignore-build.mjs`.
4. That script exits **1 (build)** whenever `VERCEL_GIT_COMMIT_REF === "main"`.
5. Therefore **any merge into `main` triggers a Production build/deploy**.

**Option A** is an **operational hold** in the Vercel dashboard (not a repo code change):

| Step | Action | Effect |
|------|--------|--------|
| A1 | Create git ref `release/production-hold` at the **current Production commit** (or note current Production deployment SHA) | Freeze known-good Production code |
| A2 | In Vercel → Project → Settings → Git: set **Production Branch** to `release/production-hold` **or** disable “Production Deployments” auto-deploy for `main` | Merges to `main` no longer become Production |
| A3 | Merge PR #310 into `main` after reviews (GitHub only) | Code lands on `main`; Production stays on hold ref |
| A4 | After final QA sign-off, either promote by setting Production Branch back to `main` (triggers one intentional deploy) **or** use Vercel “Promote to Production” from a reviewed deployment | Controlled cutover |
| A5 | Re-enable Production auto-deploy on `main` | Restore normal hotfix path |

### Answers to Gate 7 questions

1. **Prevents unapproved Production deploy?** YES, if A2 is applied before merge. Until A2, merge to `main` still deploys Production.
2. **Would merge to main still trigger Production build?** Only after A2 is reversed / if Production Branch remains `main`. With A2 active: **NO**.
3. **Changes Production behaviour?** Temporarily yes — Production stops tracking `main` until cutover. Runtime Production app and Supabase stay unchanged until an intentional promote.
4. **Hotfix deployments remain possible?** YES — deploy/hotfix by pushing to `release/production-hold`, or temporarily re-point Production Branch, or promote a specific deployment. Document the hotfix path before A2.
5. **Separate staging safer?** Prefer a **Preview** of #310 that uses **QA Supabase only** (`wfjfqrhrvfxhtehipnwv`). Do **not** create a staging deploy that points at Production Supabase (`ulfpefapjpglqrqbmgxp`). Option C (second Vercel project) is stronger but conflicts with current single-project policy unless owner overrides.
6. **Requires owner approval:** Vercel Production Branch / auto-deploy toggle; creating `release/production-hold`; promote-to-Production cutover; any env var changes (Option B).
7. **Test isolation without Production:** After A2, open a no-op PR to `main` or push an empty commit to a test branch renamed temporarily — confirm Vercel does **not** create a Production deployment; confirm Preview/QA still uses QA env vars.
8. **Rollback:** Set Production Branch back to `main` **or** re-enable auto-deploy; if a bad promote occurred, redeploy previous Production deployment SHA from Vercel history.

## DEPLOYMENT_ISOLATION_RECOMMENDATION

**Option A** for the #310 cutover window, with Preview/QA env strictly on project `wfjfqrhrvfxhtehipnwv`.

Do **not** implement Option B in-repo until Option A is accepted (Option B changes ignore-build semantics for all Production builds).

## Exact owner approval checklist

- [ ] Approve creating `release/production-hold` at current Production SHA
- [ ] Approve changing Vercel Production Branch to that hold ref (or disabling Production auto-deploy on `main`)
- [ ] Approve documented hotfix path during hold
- [ ] Approve later promote of #310 / re-point Production Branch to `main`
- [ ] Confirm Preview env vars never use Production Supabase keys

## Explicitly not authorized by this document

- Changing Vercel settings now
- Merging #310
- Production Supabase changes
- Pointing any staging URL at Production DB
