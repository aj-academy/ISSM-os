-- REAL/TEST identity classification + faculty/student self-service profile writes.
-- Local / Preview only until explicitly approved for shared QA or Production.
-- Does not delete rows. Does not change passwords or revoke sessions.

-- ---------------------------------------------------------------------------
-- users.data_class — authoritative REAL | TEST (server-owned)
-- ---------------------------------------------------------------------------
alter table public.users
  add column if not exists data_class text not null default 'REAL';

alter table public.users
  drop constraint if exists users_data_class_check;

alter table public.users
  add constraint users_data_class_check
  check (data_class in ('REAL', 'TEST'));

comment on column public.users.data_class is
  'Authoritative REAL/TEST classification. Set only by server/provisioning — never client-trusted for authorization.';

create index if not exists users_institution_data_class_idx
  on public.users (institution_id, data_class);

-- Backfill known synthetic developer mailboxes to TEST (idempotent).
update public.users
set data_class = 'TEST'
where data_class = 'REAL'
  and (
    lower(email) like '%@issm.test'
    or lower(email) like '%@issm.example'
    or lower(email) like '%.issm.test'
    or lower(email) like '%@pending-email.issm.invalid'
  );

-- Prevent ordinary authenticated clients from flipping data_class.
create or replace function public.users_guard_data_class()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.data_class is distinct from old.data_class
     and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'data_class is server-controlled'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_data_class on public.users;
create trigger users_guard_data_class
before update of data_class on public.users
for each row
execute function public.users_guard_data_class();

-- ---------------------------------------------------------------------------
-- Faculty self-service: update own personal fields only
-- ---------------------------------------------------------------------------
drop policy if exists faculty_profiles_update_own on public.faculty_profiles;
create policy faculty_profiles_update_own
on public.faculty_profiles
for update
to authenticated
using (
  user_id = auth.uid()
  and public.current_app_user_is_active()
)
with check (
  user_id = auth.uid()
  and public.current_app_user_is_active()
);

comment on policy faculty_profiles_update_own on public.faculty_profiles is
  'Active faculty may update their own profile row. Institution-controlled columns are protected by trigger.';

create or replace function public.faculty_profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Admins / service role may change institution-controlled fields.
  if coalesce(auth.role(), '') = 'service_role'
     or public.is_global_super_admin()
     or public.is_academic_admin() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.institution_id is distinct from old.institution_id
     or new.employee_id is distinct from old.employee_id
     or new.official_email is distinct from old.official_email
     or new.department is distinct from old.department
     or new.designation is distinct from old.designation
     or new.status is distinct from old.status then
    raise exception 'Faculty self-service cannot change institution-controlled fields'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists faculty_profiles_guard_self_update on public.faculty_profiles;
create trigger faculty_profiles_guard_self_update
before update on public.faculty_profiles
for each row
execute function public.faculty_profiles_guard_self_update();

-- ---------------------------------------------------------------------------
-- Student self-service: update own contact fields only (aligns app service)
-- ---------------------------------------------------------------------------
drop policy if exists student_profiles_update_own on public.student_profiles;
create policy student_profiles_update_own
on public.student_profiles
for update
to authenticated
using (
  user_id = auth.uid()
  and public.current_app_user_is_active()
)
with check (
  user_id = auth.uid()
  and public.current_app_user_is_active()
);

comment on policy student_profiles_update_own on public.student_profiles is
  'Active students may update their own profile row. Institution-controlled columns are protected by trigger.';

create or replace function public.student_profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or public.is_global_super_admin()
     or public.is_academic_admin() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.institution_id is distinct from old.institution_id
     or new.register_number is distinct from old.register_number
     or new.official_email is distinct from old.official_email
     or new.status is distinct from old.status
     or new.current_campus_id is distinct from old.current_campus_id then
    raise exception 'Student self-service cannot change institution-controlled fields'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists student_profiles_guard_self_update on public.student_profiles;
create trigger student_profiles_guard_self_update
before update on public.student_profiles
for each row
execute function public.student_profiles_guard_self_update();
