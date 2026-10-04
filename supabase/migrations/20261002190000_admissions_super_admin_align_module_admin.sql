-- Align is_admissions_super_admin with Phase 08f intent:
-- GLOBAL_SUPER_ADMIN OR ADMISSIONS MODULE_ADMIN (via is_admissions_module_admin).
-- Live projects that still evaluate only legacy global-super-admin blocked MODULE_ADMIN
-- from Team Access RPCs (assign / role / status) even when app authz allowed them.

create or replace function public.is_admissions_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_module_admin();
$$;

comment on function public.is_admissions_super_admin() is
  'True when the caller is a Global Super Admin or an ACTIVE ADMISSIONS MODULE_ADMIN with ACTIVE module access.';

revoke all on function public.is_admissions_super_admin() from public, anon;
grant execute on function public.is_admissions_super_admin() to authenticated;
