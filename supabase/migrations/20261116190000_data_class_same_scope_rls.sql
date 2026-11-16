-- Same-class visibility for identity rows that always have a user id.
-- Does not classify or delete operational rows (leads, marks, payments, etc.).
-- Service role still bypasses RLS. Apply only with owner approval — not Production/QA from this branch.

create or replace function public.current_app_user_data_class()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.data_class
  from public.users u
  where u.id = auth.uid()
$$;

comment on function public.current_app_user_data_class() is
  'Server-owned REAL/TEST class for the current Auth user. Security definer so it does not recurse through users RLS.';

revoke all on function public.current_app_user_data_class() from public;
grant execute on function public.current_app_user_data_class() to authenticated;

-- Restrictive policies AND with existing permissive policies.
-- A user can always read their own row. Everyone else must share data_class.

drop policy if exists users_restrict_same_data_class on public.users;
create policy users_restrict_same_data_class
on public.users
as restrictive
for select
to authenticated
using (
  id = auth.uid()
  or data_class = public.current_app_user_data_class()
);

comment on policy users_restrict_same_data_class on public.users is
  'REAL sessions cannot read TEST users and TEST sessions cannot read REAL users, except self.';

drop policy if exists student_profiles_restrict_same_data_class on public.student_profiles;
create policy student_profiles_restrict_same_data_class
on public.student_profiles
as restrictive
for select
to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.users owner
    where owner.id = student_profiles.user_id
      and owner.data_class = public.current_app_user_data_class()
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
  or exists (
    select 1
    from public.users owner
    where owner.id = faculty_profiles.user_id
      and owner.data_class = public.current_app_user_data_class()
  )
);

comment on policy student_profiles_restrict_same_data_class on public.student_profiles is
  'Student directory rows follow the owning user data_class.';

comment on policy faculty_profiles_restrict_same_data_class on public.faculty_profiles is
  'Faculty directory rows follow the owning user data_class.';
