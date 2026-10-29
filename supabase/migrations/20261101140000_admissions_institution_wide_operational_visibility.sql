-- ISSM College OS
-- Admissions is institution-wide. ALU/MUST campuses remain Academics operational
-- boundaries and may be destination stamps on applications/confirmations, but they
-- must not gate Admissions staff visibility. Academics continues to use
-- operational_row_campus_visible.

-- ---------------------------------------------------------------------------
-- Admissions-only visibility helper (does not replace Academics campus helper)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_operational_row_visible(p_campus_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- p_campus_id is intentionally unused: destination campus is not a permission
  -- boundary for Admissions staff. Institution + role stay in table policies.
  if public.is_global_super_admin() then
    return true;
  end if;
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  return public.is_admissions_active_staff();
end;
$$;

comment on function public.admissions_operational_row_visible(uuid) is
  'Admissions module only. True for GSA and active Admissions staff regardless of row campus_id (including NULL). Academics continues to use operational_row_campus_visible. Institution isolation remains in table policies.';

revoke all on function public.admissions_operational_row_visible(uuid) from public, anon;
grant execute on function public.admissions_operational_row_visible(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Parent Admissions policies: swap campus gate for admissions-wide helper
-- ---------------------------------------------------------------------------
drop policy if exists admission_applications_select_reader on public.admission_applications;
create policy admission_applications_select_reader
  on public.admission_applications
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_reader()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_applications_insert_writer on public.admission_applications;
create policy admission_applications_insert_writer
  on public.admission_applications
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_applications_update_writer on public.admission_applications;
create policy admission_applications_update_writer
  on public.admission_applications
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.admissions_operational_row_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_confirmations_select_reader on public.admission_confirmations;
create policy admission_confirmations_select_reader
  on public.admission_confirmations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_reader()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_confirmations_insert_manager on public.admission_confirmations;
create policy admission_confirmations_insert_manager
  on public.admission_confirmations for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_confirmations_update_manager on public.admission_confirmations;
create policy admission_confirmations_update_manager
  on public.admission_confirmations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.admissions_operational_row_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_select on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_select
  on public.admission_offering_academic_mappings for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_write on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_write
  on public.admission_offering_academic_mappings for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.admissions_operational_row_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_update on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_update
  on public.admission_offering_academic_mappings for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.admissions_operational_row_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.admissions_operational_row_visible(campus_id)
  );

-- Assessment / MET children follow parent application visibility.
create or replace function public.admissions_application_visible_to_current_user(
  p_application_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_applications application
    where application.id = p_application_id
      and application.institution_id = public.current_app_user_institution_id()
      and public.is_admissions_applications_reader()
      and public.admissions_operational_row_visible(application.campus_id)
  );
$$;

comment on function public.admissions_application_visible_to_current_user(uuid) is
  'SECURITY DEFINER. True when the current user may select that application: same institution, admissions reader, and admissions_operational_row_visible. Does not widen role access or Academics campus isolation.';

-- ---------------------------------------------------------------------------
-- Resolve destination academic campus from offering + university mapping.
-- Never uses the staff actor's operating campus.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_resolve_destination_campus(
  p_institution_id uuid,
  p_offering_id uuid,
  p_awarding_university_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_campus uuid;
  v_count integer;
begin
  if p_institution_id is null
     or p_offering_id is null
     or p_awarding_university_id is null then
    return null;
  end if;

  select count(distinct mapping.campus_id)::int, min(mapping.campus_id)
    into v_count, v_campus
  from public.admission_offering_academic_mappings mapping
  where mapping.institution_id = p_institution_id
    and mapping.admission_program_offering_id = p_offering_id
    and mapping.awarding_university_id = p_awarding_university_id
    and mapping.status = 'ACTIVE'
    and mapping.campus_id is not null;

  if v_count = 1 then
    return v_campus;
  end if;
  return null;
end;
$$;

comment on function public.admissions_resolve_destination_campus(uuid, uuid, uuid) is
  'Returns the unique ACTIVE academic mapping campus for an offering + awarding university, or NULL when zero/ambiguous. Never uses actor campus.';

revoke all on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Confirmation insert: copy application campus / resolve destination mapping.
-- Do not forbid Admissions managers when actor campus differs from destination.
-- ---------------------------------------------------------------------------
create or replace function public.admission_confirmations_require_application_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application public.admission_applications%rowtype;
  v_code text;
  v_name text;
  v_status text;
  v_resolved uuid;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;

  select *
    into v_application
  from public.admission_applications application
  where application.id = new.application_id
    and application.institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  if v_application.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;

  if new.campus_id is null then
    new.campus_id := v_application.campus_id;
  elsif v_application.campus_id is not null
        and v_application.campus_id is distinct from new.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if new.campus_id is null then
    v_resolved := public.admissions_resolve_destination_campus(
      new.institution_id,
      v_application.admission_program_offering_id,
      v_application.awarding_university_id
    );
    if v_resolved is null then
      raise exception 'CAMPUS_REQUIRED';
    end if;
    new.campus_id := v_resolved;

    update public.admission_applications
    set campus_id = v_resolved,
        updated_at = now()
    where id = v_application.id
      and institution_id = new.institution_id
      and campus_id is null;
  end if;

  select campus.code, campus.name, campus.status
    into v_code, v_name, v_status
  from public.campuses campus
  where campus.id = new.campus_id
    and campus.institution_id = new.institution_id;

  if v_code is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  -- Actor operating campus must not block destination confirmation for Admissions.
  -- Academics activation RPCs remain campus-scoped separately.

  new.snapshot_campus_code := v_code;
  new.snapshot_campus_name := v_name;
  return new;
end;
$$;

comment on function public.admission_confirmations_require_application_campus() is
  'confirm_admission insert path. Requires awarding university. Uses application campus or unique academic mapping campus for the destination university. Never stamps the staff actor campus. CAMPUS_REQUIRED when destination campus cannot be resolved.';

-- ---------------------------------------------------------------------------
-- Application create: campus optional at intake; never require actor campus match.
-- ---------------------------------------------------------------------------
create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid,
  p_campus_id uuid
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_applications%rowtype;
  v_number text;
  v_univ_id uuid := p_awarding_university_id;
  v_mapped_count integer;
  v_campus_status text;
begin
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null or p_applicant_id is null or p_admission_program_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  end if;

  if p_campus_id is not null then
    select campus.status
      into v_campus_status
    from public.campuses campus
    where campus.id = p_campus_id
      and campus.institution_id = v_inst;
    if v_campus_status is null then
      raise exception 'CAMPUS_NOT_FOUND';
    end if;
    if v_campus_status <> 'ACTIVE' then
      raise exception 'CAMPUS_INACTIVE';
    end if;
  end if;

  select count(*)::int
  into v_mapped_count
  from public.admission_program_offering_universities m
  join public.admission_awarding_universities u
    on u.id = m.awarding_university_id
   and u.institution_id = m.institution_id
  where m.institution_id = v_inst
    and m.admission_program_offering_id = p_admission_program_offering_id
    and m.status = 'ACTIVE'
    and u.status = 'ACTIVE';

  -- Intake may omit university. Confirmation requires an explicit selection later.
  if v_mapped_count = 0 then
    v_univ_id := null;
  elsif v_univ_id is not null
     and not public.admission_awarding_university_allowed_for_offering(
       v_inst, p_admission_program_offering_id, v_univ_id
     ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  v_number := public.admissions_next_application_number(v_inst);

  insert into public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    awarding_university_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by,
    campus_id
  ) values (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_univ_id,
    v_number,
    'DRAFT',
    null,
    auth.uid(),
    auth.uid(),
    p_campus_id
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_CREATED',
    'ADMISSION_APPLICATION',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'applicant_id', v_row.applicant_id,
      'admission_program_offering_id', v_row.admission_program_offering_id,
      'awarding_university_id', v_row.awarding_university_id,
      'campus_id', v_row.campus_id,
      'status', v_row.status
    )
  );

  return v_row;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid, uuid) to authenticated;

-- 3-arg wrapper: do not stamp actor campus; leave campus null until confirmation/mapping.
create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.create_admission_application(
    p_applicant_id,
    p_admission_program_offering_id,
    p_awarding_university_id,
    null
  );
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid) to authenticated;
