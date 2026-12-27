-- ISSM OS — InitPlan wrapping for faculty_profiles SELECT policies.
-- Predicates are unchanged. Campus membership, GSA, academic admin, own-row,
-- and REAL/TEST data_class isolation stay in force.
-- Production apply requires explicit approval.

begin;

drop policy if exists faculty_profiles_select_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_select_academic_admin_campus
on public.faculty_profiles
for select
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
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
    user_id = (select auth.uid())
    and (select public.current_app_user_is_active())
  )
  or (
    (select public.is_global_super_admin())
    and institution_id = (select public.current_app_user_institution_id())
  )
);

drop policy if exists faculty_profiles_restrict_same_data_class on public.faculty_profiles;
create policy faculty_profiles_restrict_same_data_class
on public.faculty_profiles
as restrictive
for select
to authenticated
using (
  user_id = (select auth.uid())
  or public.user_id_data_class_visible(user_id)
);

comment on policy faculty_profiles_select_academic_admin_campus on public.faculty_profiles is
  'Academics module admin reads faculty whose ACTIVE campus membership intersects the caller campus set. InitPlan-wrapped session helpers.';

comment on policy faculty_profiles_select_own_or_super_admin on public.faculty_profiles is
  'Own profile, or every faculty profile for Global Super Admin. InitPlan-wrapped session helpers.';

comment on policy faculty_profiles_restrict_same_data_class on public.faculty_profiles is
  'Faculty directory rows follow the owning user data_class. Owner class is read through user_id_data_class_visible so caller users RLS does not hide rows granted by permissive policies.';

commit;
