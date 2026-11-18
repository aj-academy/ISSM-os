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

-- Idempotency guard: if an earlier partial draft set REAL/TEST without provenance evidence,
-- reset those unverified rows to UNKNOWN before adding the evidence check constraint.
update public.users
set data_class = 'UNKNOWN'
where data_class in ('REAL', 'TEST')
  and (data_class_evidence is null or btrim(data_class_evidence) = '');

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

-- Prevent any direct INSERT/UPDATE of data_class or provenance columns outside classify_user_data_class().
create or replace function public.users_guard_data_class()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor uuid := auth.uid();
  v_actor_class text;
  v_internal_write boolean := current_setting('issm.data_class_write', true) = '1';
  v_write_target text := coalesce(current_setting('issm.data_class_write_target', true), '');
begin
  if tg_op = 'INSERT' then
    if coalesce(new.data_class, 'UNKNOWN') = 'UNKNOWN'
       and new.data_class_evidence is null
       and new.data_class_verified_at is null
       and new.data_class_verified_by is null then
      return new;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.data_class is not distinct from old.data_class
       and new.data_class_evidence is not distinct from old.data_class_evidence
       and new.data_class_verified_at is not distinct from old.data_class_verified_at
       and new.data_class_verified_by is not distinct from old.data_class_verified_by then
      return new;
    end if;
  end if;

  -- Every classification change must pass through classify_user_data_class() with target binding.
  if not v_internal_write or v_write_target <> coalesce(new.id::text, '') then
    raise exception 'data_class is server-controlled and must be modified via classify_user_data_class'
      using errcode = '42501';
  end if;

  if v_jwt_role = 'service_role'
     or (
       v_actor is null
       and v_jwt_role not in ('authenticated', 'anon')
       and session_user in ('postgres', 'supabase_admin')
     ) then
    return new;
  end if;

  if v_jwt_role = 'authenticated' and v_actor is not null then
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

  raise exception 'data_class is server-controlled'
    using errcode = '42501';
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
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor uuid := auth.uid();
  v_actor_class text;
  v_target public.users%rowtype;
  v_updated public.users%rowtype;
  v_class text := upper(btrim(coalesce(p_data_class, '')));
  v_evidence text := nullif(upper(btrim(coalesce(p_evidence, ''))), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_email text;
begin
  if v_jwt_role = 'anon' then
    raise exception 'CLASSIFY_USER_DATA_CLASS_FORBIDDEN'
      using errcode = '42501';
  end if;

  if v_jwt_role <> 'service_role'
     and not (
       v_actor is null
       and v_jwt_role not in ('authenticated', 'anon')
       and session_user in ('postgres', 'supabase_admin')
     ) then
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

  if v_reason is null or length(v_reason) < 5 then
    raise exception 'DATA_CLASS_REASON_REQUIRED'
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

  v_email := lower(btrim(coalesce(v_target.email, '')));
  if v_class = 'REAL' and (
    v_email like '%@issm.test'
    or v_email like '%.issm.test'
    or v_email like '%@issm.example'
    or v_email like '%@pending-email.issm.invalid'
    or v_email like '%.issm.invalid'
  ) then
    raise exception 'SYNTHETIC_EMAIL_CANNOT_BE_REAL'
      using errcode = '22023';
  end if;

  if v_actor is not null
     and v_jwt_role <> 'service_role'
     and v_target.institution_id is distinct from public.current_app_user_institution_id() then
    raise exception 'CLASSIFY_USER_DATA_CLASS_FORBIDDEN'
      using errcode = '42501';
  end if;

  perform set_config('issm.data_class_write', '1', true);
  perform set_config('issm.data_class_write_target', p_user_id::text, true);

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
  perform set_config('issm.data_class_write_target', '', true);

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
    v_reason,
    jsonb_build_object(
      'evidence', v_evidence,
      'reason', v_reason
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.classify_user_data_class(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.classify_user_data_class(uuid, text, text, text) to service_role;

-- One-time privileged bootstrap for the FIRST legitimate REAL Global Super Admin in an institution.
-- Resolves the initial UNKNOWN bootstrap deadlock without permitting self-elevation or synthetic-email promotion.
create or replace function public.bootstrap_first_real_global_super_admin(
  p_user_id uuid,
  p_evidence text,
  p_reason text
)
returns public.users
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor uuid := auth.uid();
  v_target public.users%rowtype;
  v_evidence text := nullif(upper(btrim(coalesce(p_evidence, ''))), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_email text;
  v_has_gsa_role boolean;
  v_existing_real_gsa boolean;
begin
  -- Must run in privileged owner (SQL Editor / migration) or service_role context without a client actor.
  if not (
    (v_jwt_role = 'service_role' and v_actor is null)
    or (
      v_actor is null
      and v_jwt_role not in ('authenticated', 'anon')
      and session_user in ('postgres', 'supabase_admin')
    )
  ) then
    raise exception 'BOOTSTRAP_PRIVILEGED_CONTEXT_REQUIRED'
      using errcode = '42501';
  end if;

  if v_evidence is null or v_evidence not in ('INSTITUTIONAL_ROSTER', 'ADMIN_VERIFIED') then
    raise exception 'BOOTSTRAP_EVIDENCE_INVALID'
      using errcode = '22023';
  end if;

  if v_reason is null or length(v_reason) < 10 then
    raise exception 'BOOTSTRAP_REASON_REQUIRED'
      using errcode = '22023';
  end if;

  select * into v_target
  from public.users
  where id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND'
      using errcode = 'P0002';
  end if;

  -- Serialize bootstrap per institution.
  perform 1
  from public.institutions i
  where i.id = v_target.institution_id
  for update;

  if v_target.status <> 'ACTIVE' then
    raise exception 'BOOTSTRAP_TARGET_MUST_BE_ACTIVE'
      using errcode = '22023';
  end if;

  if coalesce(v_target.data_class, 'UNKNOWN') <> 'UNKNOWN' then
    raise exception 'BOOTSTRAP_TARGET_MUST_BE_UNKNOWN'
      using errcode = '22023';
  end if;

  v_email := lower(btrim(coalesce(v_target.email, '')));
  if v_email = ''
     or v_email like '%@issm.test'
     or v_email like '%.issm.test'
     or v_email like '%@issm.example'
     or v_email like '%@pending-email.issm.invalid'
     or v_email like '%.issm.invalid' then
    raise exception 'SYNTHETIC_EMAIL_CANNOT_BE_REAL'
      using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = v_target.id
      and ur.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) into v_has_gsa_role;

  if not v_has_gsa_role then
    raise exception 'BOOTSTRAP_TARGET_MUST_HOLD_GSA_ROLE'
      using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id
    where u.institution_id = v_target.institution_id
      and u.status = 'ACTIVE'
      and u.data_class = 'REAL'
      and ur.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) into v_existing_real_gsa;

  if v_existing_real_gsa then
    raise exception 'BOOTSTRAP_ALREADY_COMPLETED'
      using errcode = '42501';
  end if;

  return public.classify_user_data_class(
    p_user_id,
    'REAL',
    v_evidence,
    'BOOTSTRAP_FIRST_REAL_GSA: ' || v_reason
  );
end;
$$;

revoke all on function public.bootstrap_first_real_global_super_admin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.bootstrap_first_real_global_super_admin(uuid, text, text) to service_role;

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
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
begin
  -- Admins / service role / database owner sessions may change institution-controlled fields.
  if v_jwt_role = 'service_role'
     or (
       auth.uid() is null
       and v_jwt_role not in ('authenticated', 'anon')
       and session_user in ('postgres', 'supabase_admin')
     )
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
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
begin
  if v_jwt_role = 'service_role'
     or (
       auth.uid() is null
       and v_jwt_role not in ('authenticated', 'anon')
       and session_user in ('postgres', 'supabase_admin')
     )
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
