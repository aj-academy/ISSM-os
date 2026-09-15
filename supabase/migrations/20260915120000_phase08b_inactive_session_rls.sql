-- ISSM College OS
-- Phase 8B — inactive Auth sessions must not retain academic Data API access.
-- Does not modify Phase 2–8A migrations.
-- Does not create Attendance tables.

create or replace function public.current_student_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select sp.id
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and public.current_app_user_is_active()
  limit 1;
$$;

create or replace function public.current_faculty_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select fp.id
  from public.faculty_profiles fp
  where fp.user_id = auth.uid()
    and public.current_app_user_is_active()
  limit 1;
$$;

grant execute on function public.current_student_profile_id() to authenticated;
grant execute on function public.current_faculty_profile_id() to authenticated;

drop policy if exists users_select_self_or_super_admin on public.users;
create policy users_select_self_or_super_admin
on public.users
for select
to authenticated
using (
  (
    id = auth.uid()
    and public.current_app_user_is_active()
  )
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

drop policy if exists user_roles_select_self_or_super_admin on public.user_roles;
create policy user_roles_select_self_or_super_admin
on public.user_roles
for select
to authenticated
using (
  (
    user_id = auth.uid()
    and public.current_app_user_is_active()
  )
  or public.is_super_admin()
);

drop policy if exists user_role_scopes_select_self_or_super_admin on public.user_role_scopes;
create policy user_role_scopes_select_self_or_super_admin
on public.user_role_scopes
for select
to authenticated
using (
  public.is_super_admin()
  or (
    public.current_app_user_is_active()
    and exists (
      select 1
      from public.user_roles ur
      where ur.id = user_role_scopes.user_role_id
        and ur.user_id = auth.uid()
    )
  )
);

drop policy if exists student_profiles_select_own_or_super_admin on public.student_profiles;
create policy student_profiles_select_own_or_super_admin
on public.student_profiles
for select
to authenticated
using (
  (
    user_id = auth.uid()
    and public.current_app_user_is_active()
  )
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

drop policy if exists faculty_profiles_select_own_or_super_admin on public.faculty_profiles;
create policy faculty_profiles_select_own_or_super_admin
on public.faculty_profiles
for select
to authenticated
using (
  (
    user_id = auth.uid()
    and public.current_app_user_is_active()
  )
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);
