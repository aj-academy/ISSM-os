# Smart login — security test results

Updated after live QA Playwright against `wfjfqrhrvfxhtehipnwv` in worktree `E:\ISSM-smart-role-login` (HEAD `cdd7c19` + local e2e hardening).

## Automated coverage map

| # | Scenario | Coverage | Result |
|---|---|---|---|
| 1 | Global Super Admin | Unit + E2E SMART-14 + ACC-01 | **PASS** |
| 2 | Admissions Admin | E2E SMART-07 + ACC-02 + placement ADMISSION-LOGIN-01 | **PASS** |
| 3 | Admissions Officer | E2E SMART-07b + ACC-03 + ADMISSION-LOGIN-02 | **PASS** |
| 4 | Academics Admin | E2E SMART-06 + ACC-04 | **PASS** |
| 5 | Faculty | E2E SMART-04 + unit CASE B (`/academics/faculty`) + AUTH-F04 | **BLOCKED live** — Auth probe failed across approved packs; unit/authz PASS; no password reset |
| 6 | Placement Admin | E2E SMART-08 + ACC-06 + placement suite | **PASS** |
| 7 | Placement Coordinator | placement-login PLACEMENT-LOGIN-06 | **PASS** |
| 8 | Module-limited staff | SMART-09 / placement cross-deny | **PASS** |
| 9 | Multi-module user (non-GSA) | Unit CASE D | **UNIT PASS / LIVE NOT TESTED** (no non-GSA multi-module QA identity) |
| 10 | Multi-campus user | Campus chrome on student mobile (`QA Review Campus`) | **PARTIAL PASS** (selector present; no multi-campus switch identity) |
| 11 | Disabled user | E2E SMART-10 + AUTH-F06 `assertActiveStatus` | **BLOCKED live** — inactive pack Auth-FAIL; unit AUTH-F06 PASS |
| 12 | Revoked module membership | Module list omits revoked | UNIT + authz contracts |
| 13 | No assignments | Unit CASE G → `/access-pending` | **UNIT PASS** (route smoke ACC-08; no live zero-grant identity) |
| 14 | Incomplete invitation | Existing provision errors | REGRESSION (unchanged) |
| 15 | Expired session | `proxy` + `loginPathForNext` | CONTRACT PASS |
| 16 | Invalid credentials | E2E SMART-12 | **PASS** |
| 17 | Unauthorized deep link | ACC-04 + route guards | **PASS** |
| 18 | Malicious external redirect | E2E SMART-13 | **PASS** |
| 19 | Stale cached role / forged requestedRole | E2E SMART-11 + placement forge | **PASS** |
| 20 | Direct other-module access | requireModule + SMART-09 | **PASS** |
| 21 | Cross-institution denial | Existing RLS + institution_id | REGRESSION (unchanged) |
| 22 | Subordinate on admin route | SMART-03 student deny admin | **PASS** |
| 23 | Role change mid-session | Next request reloads grants | DESIGN OK |
| 24 | Mobile login | MOBILE-01/02 | **PASS** |
| 25 | Logout then login | ACC-01 | **PASS** |

## Unit pack

- `tests/unit/post-login-landing.test.ts` — 15 PASS
- `tests/unit/modules.gateway.test.ts` — 8 PASS
- `tests/unit/admissions-login-scroll.test.ts` — 2 PASS (PR #311)
- Related auth validation / safe messages — PASS

## Playwright pack

- `tests/e2e/login-roles.spec.ts` — 13 PASS, 2 SKIP (faculty, inactive)
- `tests/e2e/placement-login.spec.ts` — 12 PASS
- `tests/e2e/smart-login-acceptance.spec.ts` — 8 PASS
- `tests/e2e/smart-login-mobile.spec.ts` — 2 PASS

## Security invariants verified in code + live

- No master password / login bypass
- No trust of browser role (`requestedRole` ignored)
- No open redirects
- Module login without access denies (does not bounce to another module)
- GSA cannot be claimed via GLOBAL entry without grants
- Service-role present for QA only; Production ref absent from effective env
- Email/cron/backup workers disabled for local QA

## Typecheck / build

- `npm run typecheck` — PASS
- `npm run build` — PASS
