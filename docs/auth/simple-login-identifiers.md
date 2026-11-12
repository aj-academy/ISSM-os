# Simple login identifiers (username or email)

**Branch:** `fix/simple-login-identifiers`
**Status:** Code ready locally; DB migration **prepared but not applied**

## Mechanism

1. Supabase Auth continues to use **email + password**.
2. Non-Global Super Admin login forms accept **email or short username**.
3. Global Super Admin login UI remains **email-only**.
4. Server `loginAction` resolves username to `users.email` with the privileged server client, then calls `signInWithPassword`.
5. Unknown username, inactive account, ambiguous match, and bad password all return the same safe client message.
6. Forgot-password remains **email-based**.
7. Invitations remain email-based; usernames are assigned later by administrators after migration.

## Migration

`supabase/migrations/20261112110000_users_login_username.sql`

Do **not** apply to Production or shared QA without explicit approval.

Until this migration is applied and `login_username` values are assigned, username sign-in fails closed (generic auth error). Email sign-in continues to work.

## Redacted identity inventory (local `.env.identities.local`)

All entries inspected are synthetic `@issm.test` development / E2E identities — not Production staff accounts. Passwords were not read into the report and must not be overwritten.

| Class | Example keys (redacted) | Recommended usernames (assign after migration; do not change passwords) |
| --- | --- | --- |
| Local DEV UI | `DEV_*_EMAIL` (`*-ui@issm.test`) | `acad-admin`, `acad-coord`, `acad-faculty`, `acad-student`, `adm-admin`, `adm-officer`, `plc-admin`, `plc-coord`, `plc-student`, `must-acad-*` variants |
| Security / E2E | `SECURITY_E2E_*`, `E2E_*` | `sec-coord-a`, `sec-coord-b`, `sec-faculty-a`, `sec-faculty-b`, `sec-student-a`, `sec-student-b`, `sec-inactive` |
| Global Super Admin | `DEV_GSA_EMAIL`, `SECURITY_E2E_GSA_EMAIL`, `E2E_*SUPER_ADMIN*` | **Do not assign short usernames.** Keep email-only login. Credentials unchanged. |

Production staff accounts are out of scope for automatic assignment. Recommend owners pick short unique usernames manually after migration approval.

## Non-goals (enforced)

- No Production Auth writes
- No password resets or weak passwords
- No Global Super Admin credential changes
- No automatic username assignment to live accounts

## Security notes

- No public/SECURITY DEFINER username→email RPC; resolve uses the privileged server client only.
- Unique index is global (auth namespace); tenant/campus isolation remains post-login authz.
- Reserved usernames (`admin`, `gsa`, `root`, …) rejected in app validation and DB check.
- Global Super Admin login UI and server action reject username identifiers.
- Auth failure messages stay generic; forgot-password remains email-only.
- PR #334 recovery-callback / password-reset hardenings are included on overlapping auth files.
  Vendor invite fail-closed changes from PR #334 are **not** fully merged; rebase/merge before Production if required.

## Safe deployment sequence

1. Approve and apply `20261112110000_users_login_username.sql` to QA only.
2. Controlled QA assignment of `login_username` for synthetic non-GSA accounts (no password changes).
3. QA username login + email login + forgot-password + invitation regression.
4. Production recovery / change approval, then migrate Production.
5. Assign Production staff usernames manually; never auto-overwrite passwords.
