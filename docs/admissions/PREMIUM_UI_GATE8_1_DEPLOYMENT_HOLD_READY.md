# Gate 8.1 — Production hold: execution-ready procedure (NOT activated)

**GATE_8_1_STATUS: REPO_PREP_APPLIED — AWAITING_OWNER_DASHBOARD_HOLD**  
**PRODUCTION_CHANGES: NONE** — this document does not authorize merge of #310 or Production release of premium UI.

Repo-side Option A allowlist for `release/production-hold` is on PR #310. Live Vercel Production Branch switch is **not** applied and still needs explicit owner approval after recording the current Production deployment SHA.

---

## Workstream A — Live Vercel verification status

| Field | Status |
|-------|--------|
| LIVE_VERCEL_PROJECT_VERIFIED | **NO** — no authenticated Vercel API/CLI in this worktree; no Vercel MCP tools |
| Documented project | `ajacademys-projects/issm-os` (from PR Vercel status URLs) |
| LIVE_PRODUCTION_BRANCH | **UNVERIFIED** — repo docs say `main`; **must** confirm in dashboard |
| CURRENT_PRODUCTION_DEPLOYMENT_ID | **UNVERIFIED** — owner must record from Deployments → Production |
| CURRENT_PRODUCTION_SHA | **UNVERIFIED** — record Git SHA on that Production deployment |
| PRODUCTION_SUPABASE_SCOPE | **UNVERIFIED** — expect Production env → `ulfpefapjpglqrqbmgxp`; confirm URL host |
| PREVIEW_SUPABASE_SCOPE | **UNVERIFIED** — expect Preview env → `wfjfqrhrvfxhtehipnwv`; confirm URL host |

### Exact user-visible checks (owner / operator)

In Vercel → project **issm-os** (team matching PR URLs):

1. **Settings → Git → Production Branch** — screenshot value.  
2. **Deployments** — filter Production → copy **Deployment ID**, **Commit SHA**, **created time**, domains.  
3. **Settings → Domains** — which deployment Production domains point to.  
4. **Settings → Environment Variables** — for each of `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`: scopes **Production** vs **Preview** vs **Development** (do not paste secret values into tickets; record **project ref host only**).  
5. Branch-specific env overrides (if any).  
6. **Settings → Git** / Deployment Protection — auto-assign custom domains, required checks, promotion rules.  
7. Confirm no second Vercel project auto-deploys this repo to Production.

Repo-only evidence (not live proof): `docs/VERCEL_ENVIRONMENTS.md` Production branch `main`; `vercel.json` ignoreCommand; PR #310 Vercel “Canceled by Ignored Build Step”.

---

## Workstream B — Corrected Option A (smallest safe plan)

### Hazard 1 — Hold branch ignore script

Ignore script on **the commit being built** decides SKIP/BUILD.  
A patch only on `main` does **not** change builds of `release/production-hold` until that commit is **on the hold branch**.

Local simulation **today**:

| `VERCEL_GIT_COMMIT_REF` | Result |
|-------------------------|--------|
| `main` | **BUILD** (exit 1) |
| `release/production-hold` | **SKIP** (exit 0) — hotfix broken if Production Branch points here without patch |
| `integration/admissions-premium-ui-qa` | **SKIP** (exit 0) |

### Hazard 2 — `main` as Preview during hold

While Production Branch is the hold ref, pushes/merges to `main` still **BUILD** (exit 1) and classify as **Preview** (non-Production).  
If Preview env mistakenly contains Production Supabase keys, **#310 on `main` Preview can hit Production DB**.

**MAIN_AS_PREVIEW_RISK: HIGH until Preview Supabase scope is verified QA-only.**

### PROPOSED_IGNORE_SCRIPT_DIFF (not applied)

```diff
--- a/scripts/vercel-ignore-build.mjs
+++ b/scripts/vercel-ignore-build.mjs
@@
 const approvedBranch =
   ref === "main" ||
+  ref === "release/production-hold" ||
   ref === "feature/issm-institutional-branding" ||
```

Do **not** add integration Preview allowlist in the hold-activation approval unless Preview env is proven QA-only.

### PROPOSED_IMPLEMENTATION_ORDER (strict)

These steps intentionally separate **hold activation** from **#310 merge** and from **premium Production release**.

| Step | Action | Live Production code? |
|------|--------|------------------------|
| 0 | Owner completes Workstream A checklist; records Deployment ID + SHA + domain | Unchanged |
| 1 | `git branch release/production-hold <CURRENT_PRODUCTION_SHA>` and push (identical tree to live) | Unchanged |
| 2 | On **hold branch only**, commit **only** the ignore allowlist diff; push | Unchanged **if** Production Branch still `main` (hold push SKIP today) |
| 3 | Local simulate: hold ref → exit **1**; keep evidence | Unchanged |
| 4 | Owner sets Vercel Production Branch → `release/production-hold` | **May** auto-deploy hold tip (= live SHA + ignore-only). Owner must accept this **ignore-only** Production tip or use Redeploy controls if offered |
| 5 | Supervised validation (Workstream C) — **no #310 merge** | Live stays on hold tip |
| 6 | *(Later, separate approval)* Merge #310 → `main` | Live **unchanged** if hold holds; `main` may Preview |
| 7 | *(Later, separate approval)* Promote / re-point Production to `main` | **Premium release** |

**Do not** merge ignore-only commit to `main` first while Production Branch is still `main` unless owner accepts an immediate Production deploy of that commit via `main`.

### HOLD_BRANCH_HOTFIX_READINESS

After steps 2–4: push to `release/production-hold` should **BUILD** Production (exit 1).  
Until step 2: hold ref **SKIP** — hotfix via Vercel **Redeploy** of recorded Deployment ID only.

---

## Workstream C — DEPLOYMENT_HOLD_TESTS (approval-ready; no unauthorized pushes)

### Local (safe now)

```powershell
$env:VERCEL_GIT_COMMIT_REF='main'; $env:VERCEL_ENV='preview'; node scripts/vercel-ignore-build.mjs; echo $LASTEXITCODE
# expect 1 BUILD
$env:VERCEL_GIT_COMMIT_REF='release/production-hold'; $env:VERCEL_ENV='production'; node scripts/vercel-ignore-build.mjs; echo $LASTEXITCODE
# expect 0 SKIP before patch; 1 BUILD after patch on that tree
```

### Supervised after hold activation (explicit owner auth per push)

| Test | Expect |
|------|--------|
| Trivial commit on `main` (or empty PR) | New deployment **not** Production; Production domains still serve recorded Deployment ID / hold SHA |
| Hotfix commit on `release/production-hold` | Production BUILD succeeds; domains update only if intended |
| Integration branch push | Remains SKIP unless Preview separately approved |
| Preview URL (if any) | Supabase host = QA ref only |
| Production site smoke | Login shell loads; no #310 UI if not promoted |
| Rollback | Redeploy recorded `CURRENT_PRODUCTION_DEPLOYMENT_ID` |
| Restore | Production Branch → `main` after cutover approval |

---

## EMERGENCY_HOTFIX_PLAN / ROLLBACK_PLAN

**Hotfix during hold:** commit on `release/production-hold` (post-allowlist) **or** Redeploy recorded Production deployment **or** supervised temporary Production Branch flip.  

**Rollback:** Redeploy recorded Deployment ID; or reset Production Branch to previous ref; revert ignore commit on hold if needed.

---

## Workstream D — Release checks (this run)

| Item | Result |
|------|--------|
| PR_310_LATEST_SHA | `5fbc34d229d761dde5b6feb79c060d6803c01c0b` |
| PR_310_QUALITY | **IN_PROGRESS/PENDING** on `5fbc34d2` at Gate 8.1 check time; `099cf713` previously **PASS** |
| Ignore-build | As simulated above |
| Premium features on tip | Present (prior audit); Gate 8 plan docs on tip |
| Credentials committed | No (`.env.*.local`, `qa-artifacts` gitignored) |
| #301 | Independent — keep separate |
| #302–#309 | Remain open until #310 integration succeeds |
| CROSS_INSTITUTION_STATUS | **INCOMPLETE** — Production release blocker |

---

## Decision gates (do not conflate)

| Decision | Value |
|----------|--------|
| SAFE_TO_ACTIVATE_HOLD | **CONDITIONAL** — only after live dashboard verification + Preview Supabase = QA + owner accepts ignore-only Production tip on step 4 |
| OWNER_APPROVAL_REQUIRED | **YES** — hold activation only (below) |
| SAFE_TO_MERGE_310 | **NO** until hold active **and** validated |
| SAFE_TO_RELEASE_PRODUCTION | **NO** — premium cutover is a **later** approval; cross-institution still open |

### Bounded owner-approval request (hold activation ONLY)

Approve **only** the following, **not** merge of #310 and **not** Production release of premium UI:

1. Record live Production Deployment ID + Git SHA + domains (Workstream A).  
2. Confirm Production env → Production Supabase; Preview env → QA Supabase.  
3. Create `release/production-hold` at that SHA; commit ignore allowlist **on hold only**; push.  
4. Set Vercel Production Branch to `release/production-hold`, accepting possible ignore-only Production redeploy of hold tip.  
5. Run supervised hold validation tests (no #310 merge).

Explicitly **out of scope** for this approval: merging/undrafting #310, promoting #310 to Production, closing #302–#309, #301 work, cross-institution fixtures, Prompt 08.
