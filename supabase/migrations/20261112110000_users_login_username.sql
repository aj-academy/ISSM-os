-- Optional short login usernames for non-email sign-in.
-- Prepared locally only — do not apply to Production/QA without separate approval.
-- Supabase Auth continues to authenticate with email; username resolves server-side.
-- Intentionally NO SECURITY DEFINER RPC and NO public username→email function.
-- Lookup is performed only by the application privileged server client.

begin;

alter table public.users
  add column if not exists login_username text;

comment on column public.users.login_username is
  'Optional unique short identifier for sign-in. Resolved server-side to users.email before Supabase Auth password grant. Null means email-only login.';

-- Normalize empties to null
update public.users
set login_username = null
where login_username is not null and btrim(login_username) = '';

-- Force lowercase storage so equality lookups cannot be abused via ILIKE wildcards.
update public.users
set login_username = lower(login_username)
where login_username is not null;

alter table public.users
  drop constraint if exists users_login_username_format_chk;

alter table public.users
  add constraint users_login_username_format_chk
  check (
    login_username is null
    or (
      login_username = lower(login_username)
      and login_username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'
      and login_username not in (
        'admin',
        'administrator',
        'root',
        'system',
        'support',
        'security',
        'superadmin',
        'super_admin',
        'globaladmin',
        'global_admin',
        'gsa',
        'sa',
        'null',
        'undefined',
        'api',
        'auth',
        'login',
        'logout',
        'help',
        'owner'
      )
    )
  );

-- Global uniqueness in the authentication namespace (not per-institution).
-- Login identifiers must not collide across tenants; post-login authz still enforces
-- institution and campus isolation.
create unique index if not exists users_login_username_uidx
  on public.users (login_username)
  where login_username is not null;

commit;
