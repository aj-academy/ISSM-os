# First Super Admin provisioning

Do not put a password or email into source code. Never request a password in chat.

## Development (Phase 8B)

Preferred flow after `supabase db push`:

1. Put development keys in `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`).
2. Run `npm run provision:dev`.
3. Auth Admin creates the development `superAdmin` identity.
4. `handle_new_auth_user` creates `public.users` with **no role**.
5. The script assigns `SUPER_ADMIN` only, status `ACTIVE`, on the ISSM institution.
6. Sign in at `/login` and land on `/academics/super-admin`.

A college-owned human administrator can be invited later with the same Auth Admin path. Do not type that person's password into chat or Git.

## Manual SQL fallback

1. Invite the administrator in Authentication using their official email.
2. Confirm `public.users` exists.
3. Copy `scripts/provision-super-admin.sql.template`.
4. Replace `AUTH_USER_UUID` with the Auth user id.
5. Run the SQL in the Supabase SQL editor.

## Rules

- Never share `SUPABASE_SECRET_KEY` with the browser.
- Never publish the Super Admin password in README, chat, or git.
- Later users are invited by Super Admin. They cannot register themselves as staff.
