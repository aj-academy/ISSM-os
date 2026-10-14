-- Faculty profile directory campus isolation.
-- 20260917180000 rewrote faculty_profiles_select_own_or_super_admin and
-- faculty_profiles_write_super_admin from is_super_admin() to
-- is_academic_admin(). Those permissive policies OR with the campus policies
-- in 20261014190000, so an Academics module admin can read and write every
-- faculty profile in the institution.
-- Restore Global Super Admin on the original policies. Module-admin reads
-- and writes stay on the campus policies, which use the faculty member's
-- ACTIVE user_campus_access row. Own-profile select is unchanged.
-- Does not add faculty_profiles.campus_id.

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

drop policy if exists faculty_profiles_write_super_admin on public.faculty_profiles;
create policy faculty_profiles_write_super_admin
on public.faculty_profiles
for all
to authenticated
using (
  public.is_global_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_global_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

comment on policy faculty_profiles_select_own_or_super_admin on public.faculty_profiles is
  'Own profile, or every faculty profile for Global Super Admin. Academics module admin reads use the campus policy.';

comment on policy faculty_profiles_write_super_admin on public.faculty_profiles is
  'Global Super Admin writes. Academics module admin writes use the campus policy.';
