# `users.login_username` migration review

**Date:** 27 December 2026  
**File:** `supabase/migrations/20261112110000_users_login_username.sql`  
**Status:** prepared separately. **Do not apply** to QA or Production until a dedicated approval.

## Why this is separate

Username login already calls `src/server/auth/resolve-login-email.ts`, which selects `users.login_username`. Production currently lacks the column, so username sign-in fails closed with `INTERNAL_ERROR`. That is schema drift, not a missing caller.

This optimization PR does **not** apply the migration, does **not** add it to `scripts/production-migration-allowlist.txt`, and does **not** invent a second username column.

## Compatibility

| Check | Result |
|---|---|
| Column add | `ADD COLUMN IF NOT EXISTS login_username text` |
| Empty values | Normalized to `NULL` |
| Storage | Forced lowercase |
| Format | `^[a-z0-9][a-z0-9._-]{2,31}$` plus reserved-name blocklist |
| Uniqueness | Partial unique index `users_login_username_uidx` |
| Auth model | Supabase Auth still signs in with email. Lookup is service-role only. |
| RLS / grants | No new anon grant. No `SECURITY DEFINER` username→email RPC. |
| REAL/TEST | Unchanged. Post-login authz still uses institution, campus, and `data_class`. |

## Ledger

Production project `ulfpefapjpglqrqbmgxp` did not list `20261112110000` during the 27 Dec 2026 read-only investigation. Confirm the ledger again immediately before any apply-one.

## Dependencies

- `public.users` must exist.
- Application caller `resolveLoginEmail()` must remain privileged and must not return the resolved email to the browser.
- No dependency on the Command Center, follow-up, or faculty InitPlan migrations in this package.

## Rollback

```sql
drop index if exists public.users_login_username_uidx;
alter table public.users drop constraint if exists users_login_username_format_chk;
alter table public.users drop column if exists login_username;
```

Rollback restores email-only login. Do not drop the column while any provisioned username is in use unless username login is being withdrawn.

## Apply gate

1. Separate owner approval.
2. Confirm QA first.
3. Apply-one only.
4. Verify username login for a provisioned TEST identity.
5. Keep the column off this performance PR's Production apply list.
