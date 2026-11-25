-- Forward-only correction for 20261116190000_data_class_same_scope_rls.
--
-- Problem: student_profiles_restrict_same_data_class and
-- faculty_profiles_restrict_same_data_class looked up the owning user with an
-- inline `exists (select 1 from public.users owner ...)`. That inline read runs
-- as the caller and is filtered by the caller's public.users SELECT policies.
-- Academic Admins (students without user_campus_access rows), Faculty, Class
-- Teachers and Faculty Coordinators (no permissive users policy for other
-- users) therefore lost profile rows their permissive policies already allow.
--
-- Fix: evaluate only the owner's data_class through a SECURITY DEFINER helper
-- that returns a boolean. The restrictive policies keep enforcing REAL/TEST
-- isolation and never grant access: permissive policies still decide which
-- rows a role may read. Permissive policies, users_restrict_same_data_class,
-- current_app_user_data_class() and identity_data_class_visible() are unchanged.
--
-- Scope: one helper function and two restrictive SELECT policies. No data
-- changes, no classification changes, no permissive policy changes.

do $$
begin
  if to_regprocedure('public.identity_data_class_visible(text)') is null then
    raise exception '20261118120000 requires public.identity_data_class_visible(text) from 20261116190000';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_profiles'
      and policyname = 'student_profiles_restrict_same_data_class'
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'faculty_profiles'
      and policyname = 'faculty_profiles_restrict_same_data_class'
  ) then
    raise exception '20261118120000 requires the restrictive profile policies from 20261116190000';
  end if;
end $$;

create or replace function public.user_id_data_class_visible(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when target_user_id is null or auth.uid() is null then false
    else coalesce(
      (
        select public.identity_data_class_visible(u.data_class)
        from public.users u
        where u.id = target_user_id
      ),
      false
    )
  end;
$$;

comment on function public.user_id_data_class_visible(uuid) is
  'True when the target user exists and its data_class is visible to the current session under identity_data_class_visible. Returns only a boolean. NULL or missing users return false. Security definer so the owner lookup is not filtered by the caller''s users RLS; it never grants row access on its own.';

alter function public.user_id_data_class_visible(uuid) owner to postgres;
revoke all on function public.user_id_data_class_visible(uuid) from public;
revoke all on function public.user_id_data_class_visible(uuid) from anon;
grant execute on function public.user_id_data_class_visible(uuid) to authenticated;

drop policy if exists student_profiles_restrict_same_data_class on public.student_profiles;
create policy student_profiles_restrict_same_data_class
on public.student_profiles
as restrictive
for select
to authenticated
using (
  user_id = auth.uid()
  or public.user_id_data_class_visible(user_id)
);

comment on policy student_profiles_restrict_same_data_class on public.student_profiles is
  'Student directory rows follow the owning user data_class. Owner class is read through user_id_data_class_visible so caller users RLS does not hide rows granted by permissive policies.';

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

comment on policy faculty_profiles_restrict_same_data_class on public.faculty_profiles is
  'Faculty directory rows follow the owning user data_class. Owner class is read through user_id_data_class_visible so caller users RLS does not hide rows granted by permissive policies.';
