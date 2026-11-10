# QA browser results — table overflow containment

## Environment

| Item | Value |
|------|-------|
| Worktree | `E:\ISSM-global-table-scroll-fix` |
| Branch | `fix/application-wide-table-overflow` |
| Allowed QA project | `wfjfqrhrvfxhtehipnwv` |
| Forbidden Production | `ulfpefapjpglqrqbmgxp` |
| Desktop `.env.local` | **Not copied** |
| Authentiated GSA login | **BLOCKED** — `gsa-ui@issm.test` password stale on QA (separate approval required) |

## Fixture Playwright (auth-free)

Spec: `tests/e2e/table-overflow-containment.spec.ts`

Injects Academics shell + IssmDataTable + `.issm-table-wrap` with wide/tall synthetic rows. Asserts:

- `document.documentElement.scrollWidth <= clientWidth + 1`
- body scrollWidth contained
- table `__scroll` owns overflow
- sticky headers
- last column / last row reachable after scroll

| Viewport | Result |
|----------|--------|
| 1920×1080 | PASS |
| 1366×768 | PASS |
| 1280×720 | PASS |
| 1024×768 | PASS |
| 768×1024 | PASS |
| 390×844 | PASS |
| 375×667 | PASS |

Fixture suite: **7/7 passed** (`npx playwright test tests/e2e/table-overflow-containment.spec.ts`).

## Authenticated module matrix

| Module | Routes sampled | Result | Reason |
|--------|----------------|--------|--------|
| Global Super Admin | `/super-admin/users` + other lists | BLOCKED | QA GSA password |
| Admissions | leads/applications/… | BLOCKED | QA credentials |
| Academics | students/faculty/… | BLOCKED | QA credentials |
| Placements | drives/companies/… | BLOCKED | QA credentials |
| Faculty / Student | role desks | BLOCKED | QA credentials |
| Vendor | — | N/A | No table UI in vendor-portal |

## Production inspection

| Check | Result |
|-------|--------|
| `https://issm-os.vercel.app/super-admin/users` unauthenticated | Redirects to login (read-only) |
| Authenticated Production session measurements | NOT PERFORMED (no Production writes; no Production env copy) |

## Unit / contract

| Suite | Result |
|-------|--------|
| `tests/unit/table-overflow-containment.test.ts` | PASS (3) |
| `tests/unit/issm-data-table.test.ts` | PASS (5) |
| `tests/unit/ui-bounded-scroll.test.ts` | PASS (4) |
