# Platform session resilience — Batch 2 (2026-11-14)

**Branch:** `feature/platform-session-resilience-batch2-20261114`  
**Base:** Batch-1 commit `0720cf64653b5869d3458e5e82a1e9c1cbbe4296` (PR #346 unchanged)  
**Stacked base:** Batch-1 feature branch until #346 merges  
**Production changes:** NONE  
**Shared QA migration:** NOT AUTHORISED

---

## 1. Batch-1 verification

| Check | Result |
|-------|--------|
| Commit present | `0720cf64` verified in Batch-1 worktree and as Batch-2 HEAD parent |
| PR #346 | Draft, open; **mergeable=CONFLICTING** vs main (do not rewrite Batch-1 here) |
| Feature flag | `ISSM_FORM_DRAFTS_ENABLED` default OFF |
| Migration applied | No |
| Incomplete | Module-wide draft wiring, live duration QA, JWT dashboard read |

**Regressions found in Batch-1 UX:** Access-token countdown could be read as “Session expired” / forced logout. **Corrected in Batch-2** via `SessionUiPhase`.

---

## 2. Authentication durations (QA)

| Setting | Value | Source |
|---------|-------|--------|
| JWT expiry | **UNKNOWN** | No Supabase Management token / Dashboard access in this environment |
| Refresh behaviour | Browser `refreshSession` + proxy `getUser` | Code |
| Inactivity timeout (app) | **Not enforced** | `isIdlePolicyEnforced()===false` |
| Maximum session lifetime (app) | **Not enforced** | Proposed in policy catalogue |
| Single-session-per-user | **UNKNOWN** (Supabase project setting) | Dashboard required |
| Local/global sign-out | Local default; global only via `logoutAction({scope:'global'})` | Code |

QA project ref expected: `wfjfqrhrvfxhtehipnwv`. Production ref not targeted: `ulfpefapjpglqrqbmgxp`.

---

## 3. Session fixes (Batch-2)

- Phase model: `OK | ACCESS_TOKEN_EXPIRING | REFRESHING | REFRESH_FAILED | SIGNED_OUT | OFFLINE`
- Proactive renew before access-token death; **only REFRESH_FAILED** requires sign-in
- Banner copy explicitly states token renewal is **not a logout**
- Server enforcement **design** documented in `src/lib/session/server-policy-design.ts` (inactive)

---

## 4. Form inventory & coverage

See `docs/audits/platform-form-inventory-batch2-20261114.md` (**269** rows).

| Class | Count |
|-------|------:|
| A | 1 |
| B | 29 |
| C | 177 |
| D | 48 |
| E | 14 |

**Batch-2 dirty/draft wiring added beyond Batch-1 pilots:**
- Application draft edit, counsellor discussion, fee discussion
- Student apply workspace
- Vendor profile
- Super Admin campuses drafts
- (Batch-1) Marks + attendance dirty guards retained

**Still incomplete for full-platform claim:** ~185 `dirty_guard_only` recommendations and ~21 `wire_useFormDraft` targets not all instrumented with `useFormDraft` (flag OFF; domain server store gated). Documented as remaining work — **not claimed complete**.

Irreversible (marks finalize, attendance submit, payments, publishes) remain explicit submit.

---

## 5. Migration rehearsal

Script: `scripts/qa/form-drafts-disposable-rehearsal.mjs`

| Phase | Status |
|-------|--------|
| Static SQL/RLS checks | Runnable (`--static-only`) |
| Live disposable Postgres | **BLOCKED** — no Docker/psql + `ISSM_DISPOSABLE_DATABASE_URL` unset |
| Shared QA apply | **NOT AUTHORISED** |
| Production | **NONE** |

---

## 6. Loading / error handling

- `failure-kind` taxonomy: AUTH / PERMISSION / NETWORK / DATABASE / VALIDATION / CONFLICT / RENDER
- `RouteRecovery` bounded retries (max 3), no retry for AUTH/PERMISSION, offline gate
- Ordinary data errors must not sign users out (guidance copy)

Live E2E of every “Trying again / Couldn't Load” string: **NOT RUN** (coverage gap).

---

## 7. QA matrix (honesty)

| Test | Status |
|------|--------|
| Unit (phases, failures, policy, cookie contracts) | Executed in Batch-2 |
| 30/60/90 minute live | **NOT RUN** |
| Multi-device live | **NOT RUN** |
| Cross-institution RLS live | **NOT RUN** (design: draft RLS owner+institution) |
| Mobile/desktop E2E | **NOT RUN** |
| Full production build | Pending gate run on Batch-2 |

---

## 8. Rollback

- Revert Batch-2 PR; leave #346 as-is or reconcile after main merge
- Keep `ISSM_FORM_DRAFTS_ENABLED=false`
- No shared DB objects created by Batch-2
