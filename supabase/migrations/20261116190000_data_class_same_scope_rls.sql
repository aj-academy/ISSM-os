-- Same-class visibility for identity rows that always have a user id.
-- Does not classify or delete operational rows (leads, marks, payments, etc.).
-- Service role still bypasses RLS. Apply only with owner approval — not Production/QA from this branch.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'data_class'
  ) then
    raise exception '20261116190000 requires public.users.data_class from 20261116180000';
  end if;
end $$;

create or replace function public.current_app_user_data_class()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(u.data_class, 'UNKNOWN')
  from public.users u
  where u.id = auth.uid()
$$;

comment on function public.current_app_user_data_class() is
  'Server-owned REAL/TEST/UNKNOWN class for the current Auth user. Security definer so it does not recurse through users RLS.';

revoke all on function public.current_app_user_data_class() from public;
grant execute on function public.current_app_user_data_class() to authenticated;

create or replace function public.identity_data_class_visible(target_data_class text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'TEST'
      then coalesce(target_data_class, 'UNKNOWN') = 'TEST'
    else coalesce(target_data_class, 'UNKNOWN') <> 'TEST'
  end;
$$;

comment on function public.identity_data_class_visible(text) is
  'TEST sessions read only TEST identities. Non-TEST (REAL and unclassified UNKNOWN) sessions read non-TEST identities and never read confirmed TEST identities.';

revoke all on function public.identity_data_class_visible(text) from public;
grant execute on function public.identity_data_class_visible(text) to authenticated;

-- Restrictive policies AND with existing permissive policies.
-- A user can always read their own row. TEST is strictly isolated from REAL and UNKNOWN.

drop policy if exists users_restrict_same_data_class on public.users;
create policy users_restrict_same_data_class
on public.users
as restrictive
for select
to authenticated
using (
  id = auth.uid()
  or public.identity_data_class_visible(data_class)
);

comment on policy users_restrict_same_data_class on public.users is
  'Non-TEST sessions cannot read TEST users and TEST sessions cannot read REAL or UNKNOWN users, except self.';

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
      and public.identity_data_class_visible(owner.data_class)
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
      and public.identity_data_class_visible(owner.data_class)
  )
);

comment on policy student_profiles_restrict_same_data_class on public.student_profiles is
  'Student directory rows follow the owning user data_class.';

comment on policy faculty_profiles_restrict_same_data_class on public.faculty_profiles is
  'Faculty directory rows follow the owning user data_class.';
