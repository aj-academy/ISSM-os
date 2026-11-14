# Platform session resilience & autosave audit — 2026-11-14

**Branch:** `feature/platform-session-resilience-autosave-20261114`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-platform-resilience-qa`  
**Base commit:** `origin/main` @ `6b56bef1`  
**QA Supabase ref (verified in local QA env file):** `wfjfqrhrvfxhtehipnwv`  
**Production ref (known, not targeted):** `ulfpefapjpglqrqbmgxp`  
**Production changes:** NONE

---

## A. Platform inventory (implemented)

| Module | Status | Route prefixes |
|--------|--------|----------------|
| Academics | IMPLEMENTED | `/academics/*` (+ student/faculty/coordinator rewrites) |
| Admissions | IMPLEMENTED | `/admissions/*` |
| Placements | IMPLEMENTED | `/placements/*` |
| Global Super Admin | IMPLEMENTED | `/super-admin/*` |
| Vendor portal | IMPLEMENTED | `/vendor/*` |
| HR | PARTIAL | `/super-admin/hr` only |
| Payroll | MISSING | lib stub only |
| Employer / Partner portals | MISSING | — |
| Public applicant tokens | IMPLEMENTED | `/apply`, `/forms`, `/met`, `/documents` |

~216 `page.tsx` routes. Canonical OS modules = Academics, Admissions, Placements.

## B. Roles discovered

**Platform `RoleCode`:** GLOBAL_SUPER_ADMIN, SUPER_ADMIN (legacy), MODULE_ADMIN, FACULTY_COORDINATOR, FACULTY, STUDENT, PLACEMENT_COORDINATOR.

**Admissions staff (membership):** ADMISSIONS_ADMIN, ADMISSIONS_MANAGER, COUNSELLOR, APPLICATION_REVIEWER, PANEL_MEMBER (+ reserved codes).

**Vendor:** `admission_vendor_memberships` (not `VENDOR_USER` staff role).

**Not implemented as login roles:** Institution Admin, Employer, Finance Officer (removed), HR staff.

## C. Session policy & measured behaviour

| Control | Authoritative source | Value |
|---------|----------------------|-------|
| JWT / refresh TTL | Supabase Dashboard (not in repo) | **NOT FOUND IN REPO** — must read QA/Prod Auth settings |
| Cookie maxAge | `@supabase/ssr` defaults | Not overridden in app |
| App idle logout | Not enforced | `isIdlePolicyEnforced() === false` |
| Absolute app session | Not enforced | Proposed per-role in `src/lib/session/policy.ts` |
| Proxy refresh | `src/proxy.ts` + `refreshSession()` | `getUser()` per request |
| Browser refresh | **Was unused** → now mounted via `SessionContinuityProvider` | Visibility + interval sync |

### Proposed role idle / absolute (institutional decision pending)

| Role | Idle | Absolute | Device |
|------|------|----------|--------|
| GSA | 30m | 8h | Dedicated + step-up |
| Module / Admissions Admin | 45m | 8h | Dedicated |
| Manager / Counsellor / Coordinator | 60m | 8h | Dedicated |
| Faculty | 45m | 8h | Shared |
| Student | 30m | 4h | Shared |
| Vendor | 20m | 2h | External |

## D. Session & loading root causes

1. **Long-lived tabs without navigation** — refresh only ran on proxy hits; browser client unused → apparent random logout when refresh token already dead.
2. **Post-login `signOut()` on module deny** — correct password but wrong grant clears session.
3. **RSC `setAll` cookie swallow** — token refresh during RSC may not persist cookies on that response.
4. **No session-expired copy** — users saw generic login without knowing why.
5. **Local vs global logout** — default `signOut()` is local (good); previously undocumented.
6. **Loading / “Trying again”** — page `error.tsx` Retry; admissions fan-out and soft-nav issues tracked in prior perf PRs; this branch does not fabricate timing wins.

## E. Autosave matrix (summary)

| Class | Coverage |
|-------|----------|
| A Existing autosave | MET runner only |
| B Manual + server DRAFT | Placement workspaces, marks, attendance, discussions, form builders, timetables, … |
| C Unsaved-change risk | Academic masters, people, many setup forms, application detail edit, template editor |
| D Explicit high-risk submit | Publishes, imports, payments-adjacent, finalize |
| E Read-only | Queues, student journey views |

Shared draft store: **new**, feature-flagged (`ISSM_FORM_DRAFTS_ENABLED`), migration **prepared not applied**.

## F. Implemented fixes (this PR)

| Area | Files |
|------|-------|
| Session policy catalogue | `src/lib/session/policy.ts` |
| Auth reason UX | `src/lib/session/auth-reasons.ts`, login form, `settle-auth-failure.ts` |
| Browser session continuity | `src/components/session/*`, protected + vendor layouts |
| Local logout default | `logoutAction({ scope })`, SignOutButton |
| Draft architecture | `src/lib/drafts/*`, `src/server/services/form-drafts/*`, `src/server/actions/form-drafts.ts`, `use-form-draft.ts` |
| Dirty leave guards (pilot) | Marks grid, faculty attendance roster |
| Bounded read retry helper | `src/lib/network/bounded-retry.ts` |
| Migration (approval required) | `supabase/migrations/20261114140000_platform_form_drafts.sql` |
| Tests | `tests/unit/session-policy.test.ts`, updated cookie propagation |

## G. Missing / blockers

- Supabase JWT/refresh durations not readable from repo — **blocker for claiming exact SESSION_DURATION_VERIFIED**.
- Idle / absolute enforcement needs activity tracking + institutional sign-off.
- Form-draft migration not applied to shared QA (requires disposable DB validation + approval).
- Module-by-module `useFormDraft` wiring beyond pilots not complete.
- Live multi-hour / multi-device E2E not executed in this pass (synthetic QA accounts + Preview required).
- Full loading performance before/after measurements not claimed (no invented %).

## H. Security assessment

- Return path remains `safeReturnPath` / same-origin only.
- Draft RLS owner + institution scoped.
- No plaintext draft localStorage.
- Global sign-out available only via `logoutAction({ scope: "global" })` — not wired to ordinary Sign out.
- Feature flags default OFF.
- No Production writes / deploys.

## I. Test evidence

- Unit: session policy, auth reasons, bounded retry, draft catalogue, cookie propagation contracts.
- Live E2E / 30–90 minute continuous sessions: **NOT RUN** in this pass (coverage gap).

## J. Performance

Baseline not re-measured on this branch. No fabricated improvements.

## K. QA Preview

- Isolated worktree ready.
- QA ref verified against local QA env file.
- Draft PR to follow after lint/typecheck/unit.
- `ISSM_FORM_DRAFTS_ENABLED` remains false until migration approval.

## L–N. Release

- Draft PR only; no merge.
- Rollback: revert PR; leave flag false; drop table only if migration was applied.
- Institutional decisions: approve idle policy matrix; approve draft migration on disposable then QA; confirm Supabase JWT/refresh TTLs for QA vs Prod.
