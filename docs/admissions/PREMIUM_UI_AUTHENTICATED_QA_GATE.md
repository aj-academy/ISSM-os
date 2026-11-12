# Authenticated Premium UI QA Gate

| Field | Value |
|---|---|
| Integration SHA tested | `6cd2b29d` + follow-up QA fixes on this branch |
| QA Supabase | `wfjfqrhrvfxhtehipnwv` (Production `ulfpefapjpglqrqbmgxp` refused) |
| App | `http://127.0.0.1:3015` via `phase5a-start-qa-app.mjs` |
| Working identity | `QA_ADMISSIONS_MANAGER` from `.env.qa-pr301-logins.local` |
| Blocked identities on QA | `QA_ADMISSIONS_ADMIN`, `QA_ADMISSIONS_OFFICER`, `QA_GSA` → auth `invalid_credentials` |
| Artifacts | `docs/admissions/qa-artifacts/premium-ui-gate/` |

## Fixes applied during gate

1. CI cutover regressions: placement shell + super-admin nav unit contracts.
2. Lead Desk: show premium cards through 1024px; desktop table from 1025px (stops tablet page overflow).
3. Table/shell overflow clipping for Admissions chrome.
4. Playwright gate for Manager viewport matrix + nav cutover.

## Remaining release blockers

- Re-provision or repair QA Admin / Officer / GSA passwords (authorized ops only).
- Rebase/retarget stack onto latest `main` (includes Next.js security patch #305).
- Metric accuracy vs backend queries still NOT TESTED numerically.
- Accessibility: automated contracts only; full WCAG manual NOT TESTED.
- Performance timings NOT MEASURED in this pass.
