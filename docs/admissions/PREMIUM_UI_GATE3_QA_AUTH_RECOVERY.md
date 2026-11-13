# Gate 3 — QA authentication recovery plan (approval required)

QA project only: `wfjfqrhrvfxhtehipnwv`  
Production (`ulfpefapjpglqrqbmgxp`): **do not touch**  
Password resets performed: **NONE** (awaiting owner approval)

## Diagnosis summary

| Identity | Exists | Confirmed | Banned | Login | Suspected cause | Membership |
| --- | --- | --- | --- | --- | --- | --- |
| Global Super Admin (`QA_GSA`) | YES | YES | NO | `invalid_credentials` | Local QA password env drift vs Auth password | Not verified (login blocked first) |
| Admissions Admin | YES | YES | NO | `invalid_credentials` | Same | Not verified |
| Admissions Manager | YES | YES | NO | **OK** | Working reference | Active for ISSM institution |
| Admissions Officer | YES | YES | NO | `invalid_credentials` | Same | Not verified |
| Academics Admin | YES | YES | NO | `invalid_credentials` | Same | Not verified |

Evidence: `scripts/qa/diagnose-premium-ui-qa-identities.mjs` against Admin ListUsers + `signInWithPassword`. Accounts are present and confirmed; failures are Auth credential mismatches, not missing users.

## Required recovery (QA-only) — needs explicit owner approval

Do **not** run until approved. Prefer the project's existing QA identity scripts if they authorize these flags.

1. Confirm worktree `.env.local` still points only at `wfjfqrhrvfxhtehipnwv`.
2. For each failing identity, reset password **in the QA project only** to the value already stored in the approved local QA secrets file (or generate new QA-only secrets and update the local env files).
3. Confirm `email_confirmed_at` remains set; do not ban/unban.
4. Verify staff / admissions membership rows for:
   - GSA → global super-admin membership as used by app
   - Admissions Admin / Officer / Manager → correct institution + role codes
   - Academics Admin → academics role only (must **not** gain admissions lead-ops)
5. Re-run `node scripts/qa/diagnose-premium-ui-qa-identities.mjs` — expect AUTH_ok for all five.
6. Re-run Gate 3 role matrix Playwright (Manager already covered).

### Suggested approval phrase

`CONFIRM_QA_PASSWORD_REPAIR=YES` for project `wfjfqrhrvfxhtehipnwv` identities: QA_GSA, QA_ADMISSIONS_ADMIN, QA_ADMISSIONS_OFFICER, QA_ACADEMICS_ADMIN.

## Negative controls after repair

- Academics Admin selecting Admissions Manager on login must still be denied admissions workspace.
- Officer must not see team-wide lead-ops actions reserved for Manager/Admin.
- No Production Auth Admin API calls.
