# Master mobile acceptance — pre-handover integration

Integration branch: `integration/pre-handover-mobile-pwa` @ `3ee59da5f6cee964afe355a3d173aea1d89ed4ea`  
Base: `origin/main` = `3253edef79720fcd76419977ff5c2fa645bb7e76`  
Evidence date: 2026-10-29  
Route inventory: **209** `page.tsx` files (208 product routes from the earlier audit + Track D `/offline`).

Statuses used in this document:

| Status | Meaning |
|---|---|
| IMPLEMENTED | Responsive/PWA code is present in this tree |
| AUTOMATED_TEST_PASS | Covered by a unit/contract test that passed in this integration run |
| MANUAL_TEST_PENDING | Needs human viewport/device check; **not** claimed as device-accepted |
| FAIL | Defect evidenced |
| BLOCKED | Cannot complete on this workstation without unsafe steps |
| NOT_APPLICABLE | No interactive page body / redirect-only / API |

Viewport matrix (manual only — no automated browsers on this workstation): **320, 360, 390, 430, 768, 1024, 1440** CSS px.

Sources reconciled: `TRACK_B_RESPONSIVE_COVERAGE.md`, `TRACK_C_MOBILE_COVERAGE.md`, live `src/app/**/page.tsx` inventory.

---

## 1. Shared shell (Track B)

| Check | Status | Evidence |
|---|---|---|
| Academics / Placements / Super Admin mobile drawer | IMPLEMENTED + AUTOMATED_TEST_PASS | `issm-app-shell.tsx` + `globals.css`; `mobile-academics-shell.test.ts` 5/5; `placement.shell-alignment.test.ts` 11/11 |
| Compact `.issm-mobile-topbar` under 1024 only | IMPLEMENTED + AUTOMATED_TEST_PASS | Shell unit contracts |
| Desktop 1025px+ unchanged (no permanent ops top bar) | IMPLEMENTED + AUTOMATED_TEST_PASS | Same |
| Backdrop / Escape / body lock / navigate-close | IMPLEMENTED + AUTOMATED_TEST_PASS | Shell unit contracts |
| `.issm-table-scroll` / `.issm-stack` / `.issm-touch` | IMPLEMENTED + AUTOMATED_TEST_PASS | Present in `globals.css`; Track B + C tests |
| Visual QA at full viewport matrix | MANUAL_TEST_PENDING | No browser automation on this workstation |

---

## 2. Route ownership summary

| Bucket | Pages | Owner | Responsive posture |
|---|---:|---|---|
| Auth module logins + forgot/reset | 9 | B (academics login + shared) / C (admissions, placements, super-admin, vendor logins) | IMPLEMENTED; MANUAL_TEST_PENDING |
| Academics admin | 38 | B | Shell + targeted workspaces IMPLEMENTED; MANUAL_TEST_PENDING |
| Faculty | 17 | B | IMPLEMENTED; MANUAL_TEST_PENDING |
| Coordinator | 16 | B | IMPLEMENTED; MANUAL_TEST_PENDING |
| Student (academics) | 14 | B | IMPLEMENTED; MANUAL_TEST_PENDING |
| Admissions | 53 | C | Priority lists IMPLEMENTED; remaining tables scroll-contained; MANUAL_TEST_PENDING |
| Placements | 26 | C (bodies) + B (shell) | Drive cards + table scroll IMPLEMENTED; MANUAL_TEST_PENDING |
| Super Admin | 20 | C (bodies) + B (shell) | Users/audit/campuses cards IMPLEMENTED; MANUAL_TEST_PENDING |
| Vendor portal | 8 | C | Shell + leads/dashboard IMPLEMENTED; MANUAL_TEST_PENDING |
| Public apply/forms/docs/MET + gateway | 7 | B gateway / C public forms | IMPLEMENTED; MANUAL_TEST_PENDING |
| Offline | 1 | D | IMPLEMENTED + AUTOMATED_TEST_PASS |

Redirect-only aliases (`/academics/faculty/**` → `/faculty/**`, placement admin redirects, etc.) are NOT_APPLICABLE as separate page bodies.

Attendance **logic/components** remain Track A ownership. Page wrappers that add `.issm-table-scroll` are Track B layout only — attendance behavioral acceptance is separate (see PR261 section in the integrated release report).

---

## 3. Module matrices

### 3.1 Academics / Faculty / Coordinator / Student (Track B)

| Area | Status |
|---|---|
| Shared shell + sidebar reachability under 1024 | IMPLEMENTED + AUTOMATED_TEST_PASS + MANUAL_TEST_PENDING |
| Module gateway `/`, `/unauthorized`, `/modules/denied` | IMPLEMENTED + MANUAL_TEST_PENDING |
| Student profile / assessments / results / timetable / documents | IMPLEMENTED + MANUAL_TEST_PENDING |
| Student results card/table scroll | IMPLEMENTED + AUTOMATED_TEST_PASS (contracts) + MANUAL_TEST_PENDING |
| Faculty classes / assessments / marks / timetable | IMPLEMENTED + MANUAL_TEST_PENDING |
| Coordinator enrolments / marks / documents | IMPLEMENTED + MANUAL_TEST_PENDING |
| Academics admin masters / students / faculty / mappings / timetable / assessments / marks / documents | IMPLEMENTED + MANUAL_TEST_PENDING |
| Attendance page wrappers | IMPLEMENTED (layout) |
| Attendance components (`src/components/attendance/**`) | NOT_APPLICABLE for Track B edits — behavioral coverage in Track A unit suite (PASS) |
| Essential actions removed? | No evidence of removed actions in integration diff review |
| Desktop preserved at 1025px+ | IMPLEMENTED + AUTOMATED_TEST_PASS (contracts) + MANUAL_TEST_PENDING |

### 3.2 Admissions + Assessment Center (Track C)

| Area | Status |
|---|---|
| Command center / leads / applications / counselling / interviews / confirmed | IMPLEMENTED + AUTOMATED_TEST_PASS (track-c contracts) + MANUAL_TEST_PENDING |
| Offers / fees / selected / calls / team / integrations | IMPLEMENTED + MANUAL_TEST_PENDING |
| Assessment Center (`/admissions/assessments/**`, MET, queues/assessments) | IMPLEMENTED via shared admissions table/scroll patterns + MANUAL_TEST_PENDING |
| Lifecycle stepper touch targets | IMPLEMENTED + MANUAL_TEST_PENDING |
| Remaining admissions list tables | IMPLEMENTED (contained scroll) + MANUAL_TEST_PENDING |
| Desktop tables at 1025px+ | IMPLEMENTED (kept) + MANUAL_TEST_PENDING |

### 3.3 Placements (Track B shell + Track C bodies)

| Area | Status |
|---|---|
| Shell drawer | IMPLEMENTED + AUTOMATED_TEST_PASS |
| Drive workspace cards below 1025 | IMPLEMENTED + AUTOMATED_TEST_PASS + MANUAL_TEST_PENDING |
| Other `PlacementTable` lists | IMPLEMENTED (scroll) + MANUAL_TEST_PENDING |
| Team / student data filters | IMPLEMENTED + MANUAL_TEST_PENDING |

### 3.4 Super Admin (Track B shell + Track C bodies)

| Area | Status |
|---|---|
| Shell drawer | IMPLEMENTED + AUTOMATED_TEST_PASS |
| Users / audit / campuses cards through 1024 | IMPLEMENTED + AUTOMATED_TEST_PASS + MANUAL_TEST_PENDING |
| Roles / modules / permissions / platform data / storage / data-protection | IMPLEMENTED + MANUAL_TEST_PENDING |

### 3.5 Vendor portal (Track C)

| Area | Status |
|---|---|
| Vendor shell wrapping nav (no overlay drawer) | IMPLEMENTED + AUTOMATED_TEST_PASS + MANUAL_TEST_PENDING |
| Login / forgot / dashboard / leads / import / reports / profile | IMPLEMENTED + MANUAL_TEST_PENDING |
| PR #293 FormData null submit fix | IMPLEMENTED (unchanged from `origin/main`) — code present; live submit MANUAL_TEST_PENDING / BLOCKED without QA preview |

### 3.6 Public applicant flows (Track C)

| Route | Status |
|---|---|
| `/apply/[token]`, `/forms/[slug]`, `/documents/[token]`, `/met/[token]` | IMPLEMENTED + MANUAL_TEST_PENDING |

### 3.7 PWA (Track D)

| Surface | Status |
|---|---|
| `/offline` | IMPLEMENTED + AUTOMATED_TEST_PASS |
| Manifest + icons + SW registration | IMPLEMENTED + AUTOMATED_TEST_PASS |
| Install / standalone / update / logout cache clear on real devices | MANUAL_TEST_PENDING |

---

## 4. Coverage gaps (honest)

1. **No real-device or browser viewport evidence** was collected on this workstation (policy: no automatic browsers). All visual rows remain MANUAL_TEST_PENDING.
2. Track C notes that shared B classes were consumed after integration; in-page Tailwind overflow fixes remain valid even before the shared class names were on C’s standalone branch.
3. Some low-traffic admissions/placements/super-admin detail pages rely on shared table/scroll primitives rather than dedicated card layouts. They are IMPLEMENTED for no page-widening overflow, not for card redesign.
4. Live PR #261 attendance acceptance against production remains BLOCKED without QA/production browser access (unit/contracts PASS in this tree).

---

## 5. Automated checks executed for mobile/PWA contracts

| Suite | Result |
|---|---|
| `tests/unit/mobile-academics-shell.test.ts` | 5/5 PASS |
| `tests/unit/placement.shell-alignment.test.ts` | 11/11 PASS |
| `tests/unit/track-c-mobile-operations.test.ts` | 5/5 PASS |
| `tests/unit/pwa-foundation.test.ts` | 18/18 PASS |

---

## 6. Verdict

**Code-complete for pre-handover mobile + PWA integration: YES.**  
**Real-device / viewport acceptance: NOT YET — MANUAL_TEST_PENDING across all modules.**  
**No FAIL statuses evidenced by automated integration quality.**
