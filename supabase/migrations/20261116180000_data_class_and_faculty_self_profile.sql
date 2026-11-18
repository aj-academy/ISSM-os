-- REAL/TEST identity classification + faculty/student self-service profile writes.
-- Local / Preview only until explicitly approved for shared QA or Production.
-- Does not delete rows. Does not change passwords or revoke sessions.

-- ---------------------------------------------------------------------------
-- users.data_class — authoritative REAL | TEST | UNKNOWN (server-owned)
-- ---------------------------------------------------------------------------
-- Unverified existing accounts start as UNKNOWN. Email patterns alone never
-- classify an account as TEST or REAL during migration. Promoting an account
-- to REAL or TEST requires recorded provenance evidence.
alter table public.users
  add column if not exists data_class text not null default 'UNKNOWN',
  add column if not exists data_class_evidence text,
  add column if not exists data_class_verified_at timestamptz,
  add column if not exists data_class_verified_by uuid references public.users (id) on delete set null;

alter table public.users
  alter column data_class set default 'UNKNOWN';

alter table public.users
  drop constraint if exists users_data_class_check;

alter table public.users
  add constraint users_data_class_check
  check (data_class in ('REAL', 'TEST', 'UNKNOWN'));

alter table public.users
  drop constraint if exists users_data_class_evidence_check;

alter table public.users
  add constraint users_data_class_evidence_check
  check (
    (data_class = 'UNKNOWN' and data_class_evidence is null)
    or (
      data_class in ('REAL', 'TEST')
      and data_class_evidence in (
        'PROVISION_MANIFEST',
        'SEED_SCRIPT',
        'INSTITUTIONAL_ROSTER',
        'ADMIN_VERIFIED',
        'USER_PROVISIONING'
      )
    )
  );

comment on column public.users.data_class is
  'Authoritative REAL | TEST | UNKNOWN classification. Defaults to UNKNOWN until verified with evidence; never client-trusted for authorization.';

comment on column public.users.data_class_evidence is
  'Provenance source required whenever data_class is REAL or TEST (PROVISION_MANIFEST, SEED_SCRIPT, INSTITUTIONAL_ROSTER, ADMIN_VERIFIED, USER_PROVISIONING).';

create index if not exists users_institution_data_class_idx
  on public.users (institution_id, data_class);

-- Prevent ordinary authenticated/anon clients from setting or flipping data_class.
create or replace function public.users_guard_data_class()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor uuid := auth.uid();
  v_actor_class text;
  v_internal_write boolean := current_setting('issm.data_class_write', true) = '1';
begin
  if v_jwt_role = 'service_role'
     or (v_actor is null and v_jwt_role not in ('authenticated', 'anon')) then
    return new;
  end if;

  if v_internal_write and v_jwt_role = 'authenticated' and v_actor is not null then
    select u.data_class into v_actor_class
    from public.users u
    where u.id = v_actor;

    if public.current_app_user_is_active()
       and public.is_global_super_admin()
       and coalesce(v_actor_class, 'UNKNOWN') = 'REAL'
       and new.id is distinct from v_actor then
      return new;
    end if;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.data_class, 'UNKNOWN') <> 'UNKNOWN'
       or new.data_class_evidence is not null
       or new.data_class_verified_at is not null
       or new.data_class_verified_by is not null then
      raise exception 'data_class is server-controlled'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE'
     and (
       new.data_class is distinct from old.data_class
       or new.data_class_evidence is distinct from old.data_class_evidence
       or new.data_class_verified_at is distinct from old.data_class_verified_at
       or new.data_class_verified_by is distinct from old.data_class_verified_by
     ) then
    raise exception 'data_class is server-controlled'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.users_guard_data_class() from public, anon, authenticated;

drop trigger if exists users_guard_data_class on public.users;
create trigger users_guard_data_class
before insert or update of data_class, data_class_evidence, data_class_verified_at, data_class_verified_by on public.users
for each row
execute function public.users_guard_data_class();

-- Evidence-based account classification with immutable audit trail.
-- Restricted to service_role / database owner or a verified REAL Global Super Admin (never self-elevation or TEST GSA).
create or replace function public.classify_user_data_class(
  p_user_id uuid,
  p_data_class text,
  p_evidence text default null,
  p_reason text default null
)
returns public.users
language plpgsql
security definer
set search_path = public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor uuid := auth.uid();
  v_actor_class text;
  v_target public.users%rowtype;
  v_updated public.users%rowtype;
  v_class text := upper(btrim(coalesce(p_data_class, '')));
  v_evidence text := nullif(upper(btrim(coalesce(p_evidence, ''))), '');
begin
  if v_jwt_role <> 'service_role'
     and not (v_actor is null and v_jwt_role not in ('authenticated', 'anon')) then
    if v_actor is null
       or not public.current_app_user_is_active()
       or not public.is_global_super_admin() then
      raise exception 'CLASSIFY_USER_DATA_CLASS_FORBIDDEN'
        using errcode = '42501';
    end if;

    if v_actor = p_user_id then
      raise exception 'CLASSIFY_USER_SELF_FORBIDDEN'
        using errcode = '42501';
    end if;

    select u.data_class into v_actor_class
    from public.users u
    where u.id = v_actor;

    if coalesce(v_actor_class, 'UNKNOWN') <> 'REAL' then
      raise exception 'CLASSIFY_USER_DATA_CLASS_FORBIDDEN'
        using errcode = '42501';
    end if;
  end if;

  if v_class not in ('REAL', 'TEST', 'UNKNOWN') then
    raise exception 'INVALID_DATA_CLASS'
      using errcode = '22023';
  end if;

  if v_class = 'UNKNOWN' then
    v_evidence := null;
  elsif v_class = 'REAL' then
    if v_evidence is null or v_evidence not in (
      'INSTITUTIONAL_ROSTER',
      'ADMIN_VERIFIED',
      'USER_PROVISIONING'
    ) then
      raise exception 'DATA_CLASS_EVIDENCE_REQUIRED'
        using errcode = '22023';
    end if;
  elsif v_class = 'TEST' then
    if v_evidence is null or v_evidence not in (
      'PROVISION_MANIFEST',
      'SEED_SCRIPT',
      'ADMIN_VERIFIED'
    ) then
      raise exception 'DATA_CLASS_EVIDENCE_REQUIRED'
        using errcode = '22023';
    end if;
  end if;

  select * into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND'
      using errcode = 'P0002';
  end if;

  if v_actor is not null
     and v_jwt_role <> 'service_role'
     and v_target.institution_id is distinct from public.current_app_user_institution_id() then
    raise exception 'CLASSIFY_USER_DATA_CLASS_FORBIDDEN'
      using errcode = '42501';
  end if;

  perform set_config('issm.data_class_write', '1', true);

  update public.users
  set
    data_class = v_class,
    data_class_evidence = v_evidence,
    data_class_verified_at = case when v_class = 'UNKNOWN' then null else now() end,
    data_class_verified_by = case when v_class = 'UNKNOWN' then null else v_actor end,
    updated_at = now()
  where id = p_user_id
  returning * into v_updated;

  perform set_config('issm.data_class_write', '0', true);

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    before_json,
    after_json,
    reason,
    metadata
  ) values (
    v_updated.institution_id,
    v_actor,
    case when v_actor is not null then 'GLOBAL_SUPER_ADMIN' else null end,
    'USER_DATA_CLASS_CLASSIFIED',
    'USER',
    v_updated.id,
    jsonb_build_object(
      'data_class', v_target.data_class,
      'data_class_evidence', v_target.data_class_evidence,
      'data_class_verified_at', v_target.data_class_verified_at,
      'data_class_verified_by', v_target.data_class_verified_by
    ),
    jsonb_build_object(
      'data_class', v_updated.data_class,
      'data_class_evidence', v_updated.data_class_evidence,
      'data_class_verified_at', v_updated.data_class_verified_at,
      'data_class_verified_by', v_updated.data_class_verified_by
    ),
    p_reason,
    jsonb_build_object(
      'evidence', v_evidence,
      'reason', p_reason
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.classify_user_data_class(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.classify_user_data_class(uuid, text, text, text) to service_role;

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
declare
  v_jwt_role text := coalesce(auth.role(), '');
begin
  -- Admins / service role / database owner sessions may change institution-controlled fields.
  if v_jwt_role = 'service_role'
     or (auth.uid() is null and v_jwt_role not in ('authenticated', 'anon'))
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

revoke all on function public.faculty_profiles_guard_self_update() from public, anon, authenticated;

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
declare
  v_jwt_role text := coalesce(auth.role(), '');
begin
  if v_jwt_role = 'service_role'
     or (auth.uid() is null and v_jwt_role not in ('authenticated', 'anon'))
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

revoke all on function public.student_profiles_guard_self_update() from public, anon, authenticated;

drop trigger if exists student_profiles_guard_self_update on public.student_profiles;
create trigger student_profiles_guard_self_update
before update on public.student_profiles
for each row
execute function public.student_profiles_guard_self_update();
