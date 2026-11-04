# Gate 8 — Option A deployment isolation (approval-ready; NOT applied)

**Status:** Review only. No Vercel settings changed. No merges. No deploys.

## Verified evidence (this worktree)

| Source | Finding |
|--------|---------|
| `vercel.json` | `ignoreCommand: node scripts/vercel-ignore-build.mjs` |
| `scripts/vercel-ignore-build.mjs` | Exit **1 (BUILD)** if ref is `main` (any `VERCEL_ENV`); else mostly **0 (SKIP)** |
| Local simulation | `main` → BUILD; `release/production-hold` → **SKIP**; `integration/admissions-premium-ui-qa` → SKIP |
| `docs/VERCEL_ENVIRONMENTS.md` | Production branch = `main`; one Vercel project |
| PR #310 @ `099cf713` | quality **PASS**; Vercel “Canceled by Ignored Build Step” |
| Live Vercel dashboard API | **Not verified this run** (Vercel CLI not authenticated in worktree). Do not invent Production Branch UI values beyond documented policy + ignore-script behaviour. |

## Critical correction to Gate 7 Option A wording

Changing Production Branch to `release/production-hold` **without** updating the ignore script would make Production **auto-builds skip** (exit 0), blocking emergency hotfixes on that ref.

Option A therefore needs **both**:

1. Vercel Production Branch → `release/production-hold` (dashboard), **and**
2. Minimal repo allowlist so that hold ref **builds** (ignore exit 1).

Optional alternative (dashboard-only): keep Production Branch = `main` but **disable Production auto-deploy** / require manual Promote (if available in the project UI). That path still needs owner confirmation of the exact Vercel control name after dashboard inspection.

---

## OPTION_A_EXACT_IMPLEMENTATION (proposed)

### A. Files to change (repo)

Only if using hold-branch Production:

`scripts/vercel-ignore-build.mjs` — allow Production hold ref to build.

### B. Proposed diff (NOT applied)

```diff
--- a/scripts/vercel-ignore-build.mjs
+++ b/scripts/vercel-ignore-build.mjs
@@
 const approvedBranch =
   ref === "main" ||
+  ref === "release/production-hold" ||
   ref === "feature/issm-institutional-branding" ||
   ref === "cursor/admissions-ui-ux-reconstruction-4ffe" ||
   ref.startsWith("cursor/admissions-ui-ux-reconstruction-");
```

Optional Preview for #310 QA (separate approval — opens a Preview build using **Preview** env vars only):

```diff
 const integrationPreview =
   vercelEnv === "preview" &&
-  ref === "integration/pre-handover-mobile-pwa";
+  (ref === "integration/pre-handover-mobile-pwa" ||
+    ref === "integration/admissions-premium-ui-qa");
```

Do **not** enable that Preview line unless Preview env is confirmed QA Supabase (`wfjfqrhrvfxhtehipnwv`) only.

### C. Vercel settings to change (dashboard; owner)

1. Note current Production deployment URL + git SHA (screenshot).
2. Create git branch/tag `release/production-hold` at that SHA (GitHub).
3. Merge ignore-script PR/commit to whatever branch will be Production **before** or as part of cutover sequencing (see order below).
4. Settings → Git → **Production Branch** = `release/production-hold`.
5. Confirm Production env vars remain Production-scoped; Preview env vars remain QA-scoped.
6. Confirm no custom GitHub Action deploys Production outside Vercel Git integration (repo workflows: PR quality only — verified pattern in prior gates).

### D. Required permissions

- Vercel project Admin (Git + Environment Variables).
- GitHub write to create `release/production-hold`.
- Ability to Promote / Redeploy Production.

### E. Recommended sequence

1. Owner approves Option A + ignore-script allowlist for hold ref.  
2. Land ignore-script change on current Production lineage **or** on hold branch first so Production can still build.  
3. Create `release/production-hold` @ current Production SHA; set Production Branch to it.  
4. **Validate hold** (below) without merging #310.  
5. Undraft/review/merge #310 → `main` (becomes non-Production git history / Preview-class if built).  
6. After acceptance: set Production Branch back to `main` **or** Promote a reviewed deployment → intentional Production cutover.  
7. Remove temporary Preview allowlist for integration branch if added.  
8. Close #302–#309 as superseded only after #310 is on `main`.

---

## Safety answers

1. **Unapproved Production deploy prevented?** Yes once Production Branch ≠ `main` (or Production auto-deploy disabled). Until then, merge to `main` still Production-builds.
2. **Merge #310 into main?** With hold active: `main` still **BUILDs** (ignore exit 1) but as **non-Production** deployment class; live Production stays on hold SHA. Without hold: Production deploy of #310.
3. **Ignore evaluated on merged commit?** Yes — Vercel runs ignore on the deployment’s git ref/SHA for that event (`VERCEL_GIT_COMMIT_REF` for the branch being built).
4. **Production env vars protected?** They remain on Production environment scope; Preview must not copy Production Supabase keys. **Dashboard confirmation still required.**
5. **Existing Production serves normally?** Yes until an intentional Promote / Production Branch retarget / hold-branch deploy.
6. **Emergency hotfix risk?** **High if hold ref not allowlisted** (simulated SKIP). Mitigate with proposed diff + documented manual Redeploy path.
7. **Preview isolated from Production Supabase?** Only if Preview env points at QA. #310 currently **does not Preview** (SKIP). Isolation today is local/QA testing, not a Vercel Preview of #310.
8. **Verify hold without deploying #310?** Yes — after A2, push a trivial commit to `main` (or empty PR merge) and confirm **no new Production deployment**; Production URL still serves hold SHA.
9. **Restore normal behaviour?** Production Branch → `main`; optional remove hold allowlist later; re-enable auto-deploy.
10. **Independent staging project safer?** Stronger isolation (Option C) but contradicts single-project policy; only if owner overrides. Prefer Option A + QA-scoped Preview env.

---

## VALIDATION_PLAN

```powershell
# Local ignore matrix (no deploy)
$env:VERCEL_GIT_COMMIT_REF='main'; $env:VERCEL_ENV='production'; node scripts/vercel-ignore-build.mjs; echo exit=$LASTEXITCODE  # expect 1
$env:VERCEL_GIT_COMMIT_REF='release/production-hold'; $env:VERCEL_ENV='production'; node scripts/vercel-ignore-build.mjs; echo exit=$LASTEXITCODE  # expect 1 AFTER patch; 0 BEFORE
$env:VERCEL_GIT_COMMIT_REF='integration/admissions-premium-ui-qa'; $env:VERCEL_ENV='preview'; node scripts/vercel-ignore-build.mjs; echo exit=$LASTEXITCODE  # 0 unless Preview allowlisted
```

Positive: hotfix push to `release/production-hold` creates Production deployment.  
Negative: merge/push to `main` does **not** create Production deployment while hold active.  
Preview: if allowlisted, open Preview URL and confirm `NEXT_PUBLIC_SUPABASE_URL` host is QA ref only (no secret dump; check via safe diagnostic page or network host only).

## ROLLBACK_PLAN

- Set Production Branch back to `main`.
- Or Redeploy previous Production deployment from Vercel UI.
- Revert ignore-script commit if it causes unexpected builds.

## EMERGENCY_HOTFIX_SUPPORT

During hold:

1. Cherry-pick fix onto `release/production-hold` and push (requires hold allowlisted), **or**
2. Vercel → Deployments → Redeploy prior known-good, **or**
3. Temporarily set Production Branch to `main`, deploy hotfix, then restore hold (owner-supervised).

---

## Cross-institution (Gate 8)

Prefer **disposable** Supabase/Postgres with same migrations + synthetic A/B (see `PREMIUM_UI_GATE7_CROSS_INSTITUTION_SECURITY_PLAN.md`).  
`DISPOSABLE_ENVIRONMENT_AVAILABLE`: **not provisioned**.  
Shared QA Institution B: **ADDITIONAL_APPROVAL_REQUIRED: YES**. No RLS changes.

---

## Owner approval checklist

- [ ] Approve hold-branch Production Branch switch
- [ ] Approve ignore-script allowlist for `release/production-hold`
- [ ] Approve Preview allowlist for `integration/admissions-premium-ui-qa` **only if** Preview env = QA Supabase
- [ ] Confirm Production vs Preview env scopes in dashboard
- [ ] Approve later Production cutover of #310
- [ ] Approve keeping #302–#309 open until #310 merges, then supersede-close
- [ ] Keep #301 independent
