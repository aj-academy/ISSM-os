# Smart login — security test results

Updated as validation runs complete in worktree `E:\ISSM-smart-role-login`.

## Automated coverage map

| # | Scenario | Coverage | Result |
|---|---|---|---|
| 1 | Global Super Admin | Unit `decidePostLoginLanding` + E2E SMART-14 | UNIT PASS / E2E BLOCKED (no QA env in worktree) |
| 2 | Admissions Admin | E2E SMART-07 | E2E BLOCKED (no QA env in worktree) |
| 3 | Admissions Officer | Unit CASE C + role pick | UNIT PASS |
| 4 | Academics Admin | E2E SMART-06 | E2E BLOCKED (no QA env in worktree) |
| 5 | Faculty | E2E SMART-04 | E2E BLOCKED (no QA env in worktree) |
| 6 | Placement Admin | E2E SMART-08 | E2E BLOCKED (no QA env in worktree) |
| 7 | Placement Coordinator | Unit role priority | UNIT PASS |
| 8 | Module-limited staff | Module preference deny | UNIT PASS |
| 9 | Multi-module user | Unit CASE D → `/` | UNIT PASS |
| 10 | Multi-campus user | Existing campus selectors (no new default) | REGRESSION (unchanged) |
| 11 | Disabled user | E2E SMART-10 | E2E BLOCKED (no QA env in worktree) |
| 12 | Revoked module membership | Module list omits revoked | UNIT + authz contracts |
| 13 | No assignments | Unit CASE G → `/access-pending` | UNIT PASS |
| 14 | Incomplete invitation | Existing provision errors | REGRESSION (unchanged) |
| 15 | Expired session | `proxy` + `loginPathForNext` | CONTRACT PASS |
| 16 | Invalid credentials | E2E SMART-12 | E2E BLOCKED (no QA env in worktree) |
| 17 | Unauthorized deep link | Unit CASE I ignore + route guards | UNIT PASS |
| 18 | Malicious external redirect | Unit + E2E SMART-13 | UNIT PASS / E2E BLOCKED |
| 19 | Stale cached role | Ignored `requestedRole`; live DB grants | UNIT PASS |
| 20 | Direct other-module access | Route `requireModule` | REGRESSION (unchanged) |
| 21 | Cross-institution denial | Existing RLS + institution_id | REGRESSION (unchanged) |
| 22 | Subordinate on admin route | E2E SMART-03 | E2E BLOCKED (no QA env in worktree) |
| 23 | Role change mid-session | Next request reloads grants via `requireAuthenticatedUser` | DESIGN OK |
| 24 | Mobile/PWA login | Same `/login` form + show password | MANUAL PENDING |
| 25 | Logout then login | E2E logout helpers | E2E BLOCKED (no QA env in worktree) |

## Unit pack

- `tests/unit/post-login-landing.test.ts`
- `tests/unit/modules.gateway.test.ts` (smart login contracts)
- Existing `login-roles` / `safeAppPath` tests

## Playwright pack

- `tests/e2e/login-roles.spec.ts` (smart login UI + live auth)

## Security invariants verified in code

- No master password / login bypass
- No trust of browser role
- No open redirects
- Module login without access denies (does not bounce to another module)
- GSA cannot be claimed via GLOBAL entry without grants
