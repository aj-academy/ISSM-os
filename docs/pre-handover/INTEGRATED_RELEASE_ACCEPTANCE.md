# Integrated release acceptance — pre-handover mobile + PWA

Local integration completed on 2026-10-29. No GitHub push, PR merge, Vercel production deploy, production SQL, migration reapplication, stash touch, or worktree deletion was performed.

---

## Integration identity

| Field | Value |
|---|---|
| LATEST_MAIN_SHA | `3253edef79720fcd76419977ff5c2fa645bb7e76` |
| PR261_INCLUDED | **YES** — merge `d608f1ef218b0539ae9173021d50f7f692bd2119` is ancestor of `origin/main` and of this integration tip |
| PR293_INCLUDED | **YES** — tip of `origin/main` is PR #293 (`fix(admissions): unblock Vendor Portal lead submit FormData nulls (#293)`). `src/server/actions/vendor-portal.ts` unchanged vs `origin/main` in the integration tip |
| TRACK_A_SHA | `04d4842e3f9e91d84c65ec866cf58a92f645acf8` |
| TRACK_B_SHA | `9e189806d305745a366e74911067de743830d065` |
| TRACK_C_SHA | `82fe47b6606bd40b774a72d4fbc6246430b3b9ff` |
| TRACK_D_SHA | `296e66fc61bcc6f6f6b48da641c75153556d5685` |
| Previous common baseline | `f867a6731d7097b3978f274277ea8fb532d18158` |
| INTEGRATION_WORKTREE | `E:\ISSM-prehandover-integration` |
| INTEGRATION_BRANCH | `integration/pre-handover-mobile-pwa` |
| INTEGRATION_CODE_SHA | `3ee59da5f6cee964afe355a3d173aea1d89ed4ea` (last implementation commit — Track D) |
| DOCUMENTATION | `MASTER_MOBILE_ACCEPTANCE.md` + this file committed after quality (docs-only) |

Coordinator `E:\ISSM-release-coordinator` remains detached at `f867a67`, clean, with **12** stashes preserved. Existing worktrees were not modified.

---

## CHERRY_PICKS

The integration worktree/branch already existed at verification time. It was inspected (not overwritten) and confirmed to be an auditable cherry-pick of A→B→C→D onto current `origin/main`:

| Order | Source SHA | Cherry-pick SHA on integration | Patch identity |
|---|---|---|---|
| 1 A | `04d4842` | `d6578f3` | **IDENTICAL** |
| 2 B | `9e18980` | `7d89357` | **IDENTICAL** |
| 3 C | `82fe47b` | `46551ab` | **IDENTICAL** |
| 4 D | `296e66f` | `3ee59da` | **IDENTICAL** |

History:

```
3ee59da feat(pwa): add an installable shell that keeps private data online
46551ab fix(mobile): keep operational screens usable below 1025px
7d89357 feat(mobile): add shared shell drawer and Academics responsive layouts
d6578f3 docs(attendance): record Track A PR #261 acceptance evidence
3253ede fix(admissions): unblock Vendor Portal lead submit FormData nulls (#293)  ← origin/main
```

**MERGE_CONFLICTS:** None on the verified tip (clean working tree; cherry-pick patches identical to sources).  
**INTEGRATION_FIXES:** None required after quality. Secret scan was re-run after build (build artifacts required). No code hotfix commits were added.

Source commit safety: no `supabase/migrations/**` files in any of the four track commits; no production SQL; no service-role secrets introduced (bundle secret scan PASS after build).

Untracked assignment files (`TRACK_ASSIGNMENT.md`) were ignored as instructed. Release documentation:

- `docs/pre-handover/MASTER_MOBILE_ACCEPTANCE.md`
- `docs/pre-handover/INTEGRATED_RELEASE_ACCEPTANCE.md` (this file)

No development code was recommitted with these reports.

---

## Cross-track verification

### SHARED_SHELL
- Academics and Placements use mobile drawers under 1024px (`issm-app-shell.tsx` + `globals.css`).
- Super Admin mounts the same shell and inherits the drawer.
- Desktop at 1025px+ keeps academic-admin chrome without a permanent top bar; collapse toggles remain desktop-only.
- Mobile top bar (`.issm-mobile-topbar`) appears only under 1024px for ops chrome.
- Backdrop, Escape, body scroll lock, and `onNavigate` close behavior are present and unit-tested.

### TRACK B + C
- Shared classes `.issm-table-scroll`, `.issm-stack`, `.issm-touch` exist in integrated `globals.css`.
- Operational pages use compatible card/stack/scroll layouts from Track C.
- No global CSS ownership conflict remains after sequential cherry-picks (B then C; C did not edit `globals.css`).
- No FAIL from mobile unit contracts.

### TRACK D
- `src/app/manifest.ts` + icons + `public/sw.js` + `PwaRegister` in root layout.
- Root layout still only wraps children + PWA register (no provider regression).
- Sign-out still signs out and then calls `clearPwaStateAfterSignOut()`.
- Service worker is network-only by default; denies `/api/**`, `/auth/**`, Supabase hosts, HTML documents, downloads, `Set-Cookie`, `no-store`/`private`.
- Offline page is a static fallback with no writes.

### PR261
- Attendance core trees (`src/lib/attendance/**`, `src/server/services/attendance/**`, `src/server/actions/attendance.ts`, `src/server/authz/attendance-access.ts`, `src/components/attendance/**`) are **unchanged** vs `origin/main` in this integration tip.
- Track A commit is documentation/evidence only (`TRACK_A_PR261_ACCEPTANCE.md`).
- Attendance unit suite **45/45 PASS** (class-teacher, faculty-summary, session-roster, marking UI, foundation security).
- Morning/Afternoon, Class Teacher TWICE_DAILY lock contracts, student-history helpers, coordinator correction permissions, and PERIOD_WISE contracts remain as on main.

### PR293
- Vendor Portal FormData null-handling (`vendorLeadFormPayload` / `admissionsFormPayload`) preserved byte-for-byte vs `origin/main`.

---

## MOBILE_ROUTE_COVERAGE

See `docs/pre-handover/MASTER_MOBILE_ACCEPTANCE.md`.

| Field | Status |
|---|---|
| MOBILE_ROUTE_COVERAGE | **209 pages inventoried**; code IMPLEMENTED for owned modules; **MANUAL_TEST_PENDING** for all real viewports/devices |
| SHARED_SHELL | PASS (automated) / MANUAL_TEST_PENDING (visual) |
| ADMISSIONS_MOBILE | IMPLEMENTED / MANUAL_TEST_PENDING |
| ACADEMICS_MOBILE | IMPLEMENTED / MANUAL_TEST_PENDING |
| PLACEMENTS_MOBILE | IMPLEMENTED / MANUAL_TEST_PENDING |
| SUPER_ADMIN_MOBILE | IMPLEMENTED / MANUAL_TEST_PENDING |
| VENDOR_MOBILE | IMPLEMENTED / MANUAL_TEST_PENDING |

---

## PWA

| Field | Status |
|---|---|
| PWA_MANIFEST | PASS — `src/app/manifest.ts` (`ISSM College OS` / `ISSM OS`, standalone, start `/`) |
| SERVICE_WORKER | PASS — `public/sw.js` + registration component; 18/18 PWA unit tests |
| CACHE_SECURITY | PASS — sensitive paths network-only; no authenticated document caching in SW design/tests |
| LOGOUT_SECURITY | PASS — sign-out clears PWA caches / unregisters (unit-covered) |
| OFFLINE_FALLBACK | PASS — `/offline` exists; navigation failure falls back; no offline write path |

---

## Quality gates (this integration tree)

Executed sequentially on Windows to avoid memory exhaustion.

| Gate | Result |
|---|---|
| TYPECHECK | **PASS** (`tsc --noEmit`, exit 0, ~10s — definitive, did not hang) |
| LINT | **PASS** (exit 0; 1 pre-existing warning in `tests/e2e/table-ux-browser-acceptance.spec.ts` unused eslint-disable) |
| UNIT_TESTS | **PASS** — 488 files passed / 14 skipped; **4027 tests passed** / 76 skipped (live/integration skips) |
| ATTENDANCE_TESTS | **PASS** — 45/45 |
| PWA_TESTS | **PASS** — 18/18 |
| Track B mobile tests | **PASS** — 16/16 (shell + placement shell alignment) |
| Track C mobile tests | **PASS** — 5/5 |
| SQL_GUARDS | **PASS** — 19/19 |
| SECRET_SCAN | **PASS** — AUTH-F10 after production build |
| BUILD | **PASS** — `next build` exit 0 (Next.js 16.3.5 Turbopack) |

No test was classified PASS if skipped or aborted.

### Skipped tests assessment (76)

All 76 skips are gated live/lab suites (`describe.skipIf` / lab flags) that require local LIVE identities, isolated DEV write targets, or optional DR lab env. Examples: `tests/integration/*.live.test.ts`, phase6b/6c restore labs, admissions live RLS.

| Question | Assessment |
|---|---|
| Release-critical for this Mobile + PWA code merge? | **No** — unit/contract coverage for shell, operations mobile, PWA, attendance, and SQL guards already passed |
| Still required before production handover? | **Yes for live UI** — run selected live suites and device QA against QA Supabase `wfjfqrhrvfxhtehipnwv` after Preview |
| Blocks SAFE_TO_PUSH by itself? | **No** |

---

## Preview deployment configuration (repo-local findings)

| Finding | Detail |
|---|---|
| `vercel.json` | `ignoreCommand` → `scripts/vercel-ignore-build.mjs`; region `hnd1` |
| Auto-build allowlist | Builds only for `main`, `feature/issm-institutional-branding`, and `cursor/admissions-ui-ux-reconstruction*` |
| This branch | `integration/pre-handover-mobile-pwa` is **not** allowlisted → Ignored Build Step exits `0` (**skip**) |
| Vercel CLI / dashboard on this workstation | **Unavailable** (`vercel` not installed; `gh` unauthenticated) → live Preview env values are **OWNER_VERIFICATION_REQUIRED** |
| Required Preview vars (names only) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL`, `SUPABASE_SECRET_KEY`; email/`CRON_SECRET`/`RESEND_*`/`SMTP_*` must not enable live production sends |
| Target QA ref | `wfjfqrhrvfxhtehipnwv` |
| Forbidden production ref | `ulfpefapjpglqrqbmgxp` |
| Cron | Documented as production-only; workers require `CRON_SECRET` bearer. Confirm Preview does not share production cron secret / schedule |

**Do not assume Preview is safe merely because it is not Production.** Owner must confirm Preview env points at QA keys only before any deploy.

---

## MANUAL_DEVICE_TESTS / PR261_LIVE_ACCEPTANCE

| Item | Status |
|---|---|
| MANUAL_DEVICE_TESTS | **PENDING** — not run (no automatic browsers; no device lab on this pass) |
| PR261_LIVE_ACCEPTANCE | **BLOCKED** on this workstation for live UI; unit/contract PASS; see `TRACK_A_PR261_ACCEPTANCE.md` |

---

## QA preview acceptance plan (DO NOT DEPLOY AUTOMATICALLY)

### Project refs

| Environment | Supabase project ref | Rule |
|---|---|---|
| **QA** | `wfjfqrhrvfxhtehipnwv` | Only allowed preview target for this handover cycle |
| **Production** | `ulfpefapjpglqrqbmgxp` | **DO NOT** point preview or local QA at production |

### Before any preview deploy (owner checklist)

1. Confirm Vercel **Preview** (or dedicated QA) env:
   - `NEXT_PUBLIC_SUPABASE_URL` host contains `wfjfqrhrvfxhtehipnwv`
   - Anon key matches QA project only
2. Confirm **no** production service-role key is present in Preview env.
3. Confirm outbound email/WhatsApp providers are disabled or hard-guarded to synthetic recipients (existing outbound recipient policy / allowlists).
4. Confirm test accounts are QA-only synthetic identities — not production staff emails.
5. Confirm production data remains untouched (no `db push`, no migration apply to `ulfpefapjpglqrqbmgxp`).
6. Deploy **only** after explicit owner approval of branch `integration/pre-handover-mobile-pwa` (push + Preview — **not** Production).

### Device / PWA manual script (QA URL only)

1. Android Chrome: install PWA; launch standalone; login; navigate Academics + Admissions; logout; confirm re-auth required and caches cleared.
2. iPhone Safari: Add to Home Screen; standalone launch; same login/logout.
3. Role navigation: Student, Faculty, Class Teacher/Coordinator, Academic Admin, Admissions, Placements, Super Admin, Vendor — open drawer under 390/430; confirm every sidebar destination reachable.
4. Attendance: Morning/Afternoon CT path; PERIOD_WISE faculty path; student history shows only own conducted marks; coordinator corrections queue visible to coordinator only.
5. Forms/documents: public apply + MET + document token pages usable at 390 without page-level horizontal overflow.
6. Offline: enable airplane mode after install; navigate → `/offline`; attempt write/submit → must fail closed (no silent offline success).
7. Cache isolation: authenticated HTML must not appear from cache after logout.
8. PWA update: ship a waiting worker in QA; confirm single “Update ready” control; reload applies new worker.

Viewport spot-checks: 320, 360, 390, 430, 768, 1024, 1440.

---

## HANDOVER_BLOCKERS

| Blocker | Severity | Notes |
|---|---|---|
| Real-device / viewport acceptance not yet run | **Required before production** | Code complete; manual pending |
| PR261 live UI acceptance not run against QA/production UI | **Required before claiming live attendance sign-off** | Unit PASS |
| Integration branch not on GitHub | Process | Local only until owner authorizes push |
| QA Preview not deployed | Process | Plan ready; no auto-deploy |

Non-blockers for *local integration completeness*: typecheck, lint, unit, attendance, PWA, SQL guards, secret scan, build — all PASS.

---

## Readiness

| Gate | Value |
|---|---|
| READY_FOR_GITHUB | **YES** (local tip is clean + quality green) — push only when owner authorizes |
| READY_FOR_QA_DEPLOY | **YES** after env checklist above — **not** auto-deployed |
| READY_FOR_PRODUCTION | **NO** — requires GitHub review, QA Preview device acceptance, and explicit production release approval |
| QA_PREVIEW_READINESS | **READY TO PLAN** — env verification required before first Preview |
| PARALLEL_EXECUTION / local combined app | **DELIVERED** at `E:\ISSM-prehandover-integration` |

---

## EXACT_NEXT_ACTION

1. Owner verifies Vercel **Preview** env uses only QA Supabase `wfjfqrhrvfxhtehipnwv` (browser + server keys) and excludes production `ulfpefapjpglqrqbmgxp`.
2. Owner either allowlists `integration/pre-handover-mobile-pwa` in `scripts/vercel-ignore-build.mjs` for one Preview cycle **or** triggers a manual Preview deploy after push.
3. Owner authorizes push + PR creation (not merge).
4. Run device/PWA manual script on the Preview URL; complete PR261 live UI acceptance on QA.
5. Only after QA sign-off: merge and perform a controlled production release (separate explicit approval).

**STOP.** No push, PR, deploy, or production changes in this preparation cycle.
