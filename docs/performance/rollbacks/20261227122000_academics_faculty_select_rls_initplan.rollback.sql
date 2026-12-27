-- Rollback for 20261227122000_academics_faculty_select_rls_initplan.sql
-- Restores the pre-InitPlan faculty_profiles SELECT policy text.

drop policy if exists faculty_profiles_select_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_select_academic_admin_campus
on public.faculty_profiles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
      and access_row.institution_id = faculty_profiles.institution_id
      and public.current_app_user_has_campus_access(access_row.campus_id)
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
    public.is_global_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

drop policy if exists faculty_profiles_restrict_same_data_class on public.faculty_profiles;
create policy faculty_profiles_restrict_same_data_class
on public.faculty_profiles
as restrictive
for select
to authenticated
using (
  user_id = auth.uid()
  or public.user_id_data_class_visible(user_id)
);
