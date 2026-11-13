# Premium UI QA Gate 4 — Authorized QA password recovery & role acceptance

Date: 2026-11-04  
Worktree: `D:\ISSM ADMISSION\ISSM-os-premium-integration-qa`  
Branch: `integration/admissions-premium-ui-qa`  
PR: https://github.com/aj-academy/ISSM-os/pull/310  
QA project: `wfjfqrhrvfxhtehipnwv` · Production refused: `ulfpefapjpglqrqbmgxp`

## Owner approval

Confirmed for **exactly four** existing QA Auth password recoveries only. No account creation, email/membership/RLS/migration/Production changes.

## Recovery method

- Script: `scripts/qa/gate4-qa-password-repair.mjs`
- Pattern: Auth Admin `updateUserById` (same audited approach as attendance E5 repair)
- Confirmation: `CONFIRM_QA_PASSWORD_REPAIR=YES`
- Credential handoff: sync to existing gitignored `.env.qa-pr301-logins.local` (never printed, never committed)
- Allowlist: four frozen Auth user IDs + email keys; Manager excluded
- Max updates: 4; skip if already authenticating (idempotent)

### Results

| Role | Auth User ID | Updated | Verify |
| --- | --- | --- | --- |
| QA_GSA | `6d88e4cc-…` | YES | AUTH_ok |
| QA_ADMISSIONS_ADMIN | `73a3f720-…` | YES | AUTH_ok |
| QA_ADMISSIONS_OFFICER | `df024234-…` | YES | AUTH_ok |
| QA_ACADEMICS_ADMIN | `d802b7e3-…` | YES | AUTH_ok |
| QA_ADMISSIONS_MANAGER | unchanged | NO | AUTH_ok |

`PASSWORDS_UPDATED_COUNT=4` · `OTHER_ACCOUNTS_MODIFIED=0` · `PRODUCTION_AUTH_CHANGES=NONE`

## Membership observations (read-only; not modified)

- GSA: `GLOBAL_SUPER_ADMIN` + module access ADMISSIONS/ACADEMICS
- Admissions Admin: staff `ADMISSIONS_ADMIN` + `MODULE_ADMIN` role + ADMISSIONS module
- Admissions Officer fixture: staff role_code is also `ADMISSIONS_ADMIN` (not COUNSELLOR) — Officer-vs-Admin permission differentiation **blocked by fixture**, not by password recovery
- Manager: `ADMISSIONS_MANAGER`
- Academics Admin: `MODULE_ADMIN` on ACADEMICS only (no admissions staff membership)

## Login / UI

See Gate 4 Playwright evidence under `docs/admissions/qa-artifacts/premium-ui-gate4/` (gitignored).

## My Work

- Manager/Admin/Officer: load without “Unable to load work queue”
- Non-empty assigned/overdue fixtures: **BLOCKED** (QA still has 0 followups / 0 tasks) — dual-query archive exclusion covered by unit contracts
- No DB fixture creation (out of approval scope)

## Cross-institution

Single institution fixture `6131c818-…` — full multi-institution PASS **NOT TESTED**

## Quality

Local critical units + SQL guards + secret scan PASS. Full lint/typecheck/build/CI to be confirmed on push.
