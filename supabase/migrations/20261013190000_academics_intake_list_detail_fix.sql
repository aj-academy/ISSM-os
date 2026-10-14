-- Correct the campus-scoped Academics list and detail functions.
-- admission_program_offerings has code, not name. Programme display uses programmes.name.
-- A confirmed student without a linked auth user stays eligible for intake.
-- Genuine identity conflicts stay exceptions. Does not edit 20261013120000.

create or replace function public.academics_confirmed_intake_identity_conflict(
  p_institution_id uuid,
  p_linked_user_id uuid,
  p_email text,
  p_mobile text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1
      from public.users linked
      where linked.id = p_linked_user_id
        and linked.institution_id is distinct from p_institution_id
    )
    or (
      select count(*)
      from public.users account
      where account.institution_id = p_institution_id
        and length(btrim(coalesce(p_email, ''))) > 0
        and lower(btrim(account.email)) = lower(btrim(p_email))
    ) > 1
    or exists (
      select 1
      from public.users account
      where account.institution_id = p_institution_id
        and length(btrim(coalesce(p_mobile, ''))) > 0
        and account.phone is not null
        and regexp_replace(account.phone, '[^0-9]', '', 'g') <> ''
        and regexp_replace(account.phone, '[^0-9]', '', 'g')
          = regexp_replace(p_mobile, '[^0-9]', '', 'g')
        and lower(btrim(account.email)) is distinct from lower(btrim(coalesce(p_email, '')))
    );
$$;

revoke all on function public.academics_confirmed_intake_identity_conflict(uuid, uuid, text, text)
  from public, anon, authenticated;

create or replace function public.academics_confirmed_intake_workspace_status(
  p_confirmation_status text,
  p_mapping_present boolean,
  p_handover_status text,
  p_failure_code text,
  p_email text,
  p_identity_conflict boolean
)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(p_identity_conflict, false)
     and p_handover_status is distinct from 'COMPLETED' then 'EXCEPTIONS'
    when p_confirmation_status = 'CONFIRMED'
     and p_handover_status is distinct from 'COMPLETED'
     and length(btrim(coalesce(p_email, ''))) = 0
      then 'EXCEPTIONS'
    else public.academics_admission_handover_workspace_status(
      p_confirmation_status,
      p_mapping_present,
      p_handover_status,
      p_failure_code
    )
  end;
$$;

comment on function public.academics_confirmed_intake_workspace_status(text, boolean, text, text, text, boolean) is
  'Intake workspace status. A missing auth user does not make a confirmed admission an exception. Blank email and identity conflicts do.';

create or replace function public.academics_flag_admission_identity_conflict(
  p_confirmation_id uuid,
  p_campus_id uuid,
  p_failure_code text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_handover public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;
  if p_failure_code not in (
    'IDENTITY_AMBIGUOUS',
    'IDENTITY_CONFLICT',
    'IDENTITY_CROSS_INSTITUTION'
  ) then
    raise exception 'ACADEMICS_VALIDATION: identity review code is not allowed';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
    and campus_id = p_campus_id
    and status = 'CONFIRMED';
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: confirmation was not found';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;

  if found and v_handover.status = 'COMPLETED' then
    return v_handover.id;
  end if;

  if found then
    update public.admission_student_handovers
    set status = 'NEEDS_REVIEW',
        failure_code = p_failure_code,
        failure_reason = 'Student identity requires Admissions review',
        updated_at = now()
    where id = v_handover.id
    returning * into v_handover;
  else
    insert into public.admission_student_handovers (
      institution_id,
      admission_confirmation_id,
      application_id,
      applicant_id,
      admission_program_offering_id,
      status,
      failure_code,
      failure_reason
    ) values (
      v_inst,
      v_conf.id,
      v_conf.application_id,
      v_conf.applicant_id,
      v_conf.admission_program_offering_id,
      'NEEDS_REVIEW',
      p_failure_code,
      'Student identity requires Admissions review'
    )
    returning * into v_handover;
  end if;

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values (
    v_inst,
    v_handover.id,
    'IDENTITY_REVIEW_REQUIRED',
    p_failure_code,
    auth.uid()
  );

  return v_handover.id;
end;
$$;

revoke all on function public.academics_flag_admission_identity_conflict(uuid, uuid, text)
  from public, anon;
grant execute on function public.academics_flag_admission_identity_conflict(uuid, uuid, text)
  to authenticated;

comment on function public.academics_flag_admission_identity_conflict(uuid, uuid, text) is
  'Records an identity conflict for Admissions review. Does not create a student profile or enrolment.';


create or replace function public.academics_list_admission_handovers(
  p_campus_id uuid,
  p_workspace_status text default null,
  p_search text default null,
  p_programme_id uuid default null,
  p_confirmed_from date default null,
  p_confirmed_to date default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  total_count bigint,
  campus_id uuid,
  awarding_university_name text,
  section_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_status text := nullif(upper(btrim(coalesce(p_workspace_status, ''))), '');
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  if v_status is not null
     and v_status not in ('AWAITING_SETUP', 'READY', 'ACTIVATED', 'EXCEPTIONS') then
    raise exception 'ACADEMICS_VALIDATION: invalid workspace status filter';
  end if;

  return query
  with base as (
    select
      c.id as confirmation_id,
      h.id as handover_id,
      coalesce(
        nullif(btrim(c.snapshot_applicant_name), ''),
        btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
      ) as student_name,
      c.admission_number,
      coalesce(c.snapshot_application_number, app.application_number) as application_number,
      a.email,
      a.mobile,
      coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
      coalesce(
        nullif(btrim(c.snapshot_programme_name), ''),
        p.name,
        o.code
      ) as programme_name,
      (c.confirmed_at at time zone 'UTC')::date as admission_date,
      c.status as admission_status,
      h.status as handover_status,
      (m.id is not null) as mapping_present,
      coalesce(ay.name, ay.code, b.code) as academic_year_label,
      sem.name as semester_name,
      sec.name as section_name,
      null::text as specialization_name,
      h.student_profile_id,
      h.failure_code,
      h.failure_reason,
      h.last_attempt_at,
      coalesce(h.resolved_user_id, h.user_id, a.user_id) as trusted_user_id,
      public.academics_confirmed_intake_identity_conflict(
        c.institution_id, a.user_id, a.email, a.mobile
      ) as identity_conflict,
      c.campus_id,
      coalesce(
        nullif(btrim(c.snapshot_awarding_university_name), ''),
        univ.name
      ) as awarding_university_name,
      coalesce(h.academic_section_id, m.section_id) as section_id,
      public.academics_confirmed_intake_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code,
        a.email,
        public.academics_confirmed_intake_identity_conflict(c.institution_id, a.user_id, a.email, a.mobile)
      ) as workspace_status
    from public.admission_confirmations c
    join public.admission_applicants a
      on a.id = c.applicant_id
     and a.institution_id = c.institution_id
    join public.admission_applications app
      on app.id = c.application_id
     and app.institution_id = c.institution_id
    join public.admission_program_offerings o
      on o.id = c.admission_program_offering_id
     and o.institution_id = c.institution_id
    left join public.admission_student_handovers h
      on h.admission_confirmation_id = c.id
     and h.institution_id = c.institution_id
    left join public.admission_offering_academic_mappings m
      on m.admission_program_offering_id = c.admission_program_offering_id
     and m.institution_id = c.institution_id
     and m.status = 'ACTIVE'
     and m.campus_id = c.campus_id
     and m.awarding_university_id is not distinct from c.awarding_university_id
    left join public.programmes p
      on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
    left join public.batches b
      on b.id = coalesce(h.academic_batch_id, m.batch_id)
    left join public.academic_years ay
      on ay.id = b.academic_year_id
    left join public.semesters sem
      on sem.id = coalesce(h.academic_semester_id, m.semester_id)
    left join public.sections sec
      on sec.id = coalesce(h.academic_section_id, m.section_id)
    left join public.admission_awarding_universities univ
      on univ.id = c.awarding_university_id
     and univ.institution_id = c.institution_id
    where c.institution_id = v_inst
      and c.status = 'CONFIRMED'
      and c.campus_id = p_campus_id
      and c.campus_id is not null
      and (p_programme_id is null or coalesce(h.programme_id, m.programme_id, o.programme_id) = p_programme_id)
      and (p_confirmed_from is null or (c.confirmed_at at time zone 'UTC')::date >= p_confirmed_from)
      and (p_confirmed_to is null or (c.confirmed_at at time zone 'UTC')::date <= p_confirmed_to)
      and (
        v_search is null
        or c.admission_number ilike '%' || v_search || '%'
        or coalesce(c.snapshot_application_number, app.application_number) ilike '%' || v_search || '%'
        or coalesce(c.snapshot_applicant_name, '') ilike '%' || v_search || '%'
        or a.email ilike '%' || v_search || '%'
        or coalesce(a.mobile, '') ilike '%' || v_search || '%'
        or a.first_name ilike '%' || v_search || '%'
        or a.last_name ilike '%' || v_search || '%'
      )
  ),
  filtered as (
    select *
    from base b
    where v_status is null or b.workspace_status = v_status
  ),
  counted as (
    select count(*)::bigint as total_count from filtered
  )
  select
    f.confirmation_id,
    f.handover_id,
    f.student_name,
    f.admission_number,
    f.application_number,
    f.email,
    f.mobile,
    f.programme_id,
    f.programme_name,
    f.admission_date,
    f.admission_status,
    f.handover_status,
    f.workspace_status,
    f.mapping_present,
    f.academic_year_label,
    f.semester_name,
    f.section_name,
    f.specialization_name,
    f.student_profile_id,
    f.failure_code,
    f.failure_reason,
    f.last_attempt_at,
    case
      when f.workspace_status = 'ACTIVATED' then 'Activated in Academics'
      when f.workspace_status = 'READY' then 'Ready for academic activation'
      when f.workspace_status = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when f.workspace_status = 'EXCEPTIONS' and length(btrim(coalesce(f.email, ''))) = 0
        then 'Applicant email is required before activation'
      when f.workspace_status = 'EXCEPTIONS'
       and (
         coalesce(f.failure_code, '') like 'IDENTITY_%'
         or f.identity_conflict
       )
        then 'Student identity requires Admissions review'
      when f.workspace_status = 'EXCEPTIONS'
        then coalesce(nullif(btrim(f.failure_reason), ''), 'Handover requires review')
      else 'Review required'
    end as readiness_summary,
    c.total_count,
    f.campus_id,
    f.awarding_university_name,
    f.section_id
  from filtered f
  cross join counted c
  order by
    case f.workspace_status
      when 'EXCEPTIONS' then 0
      when 'AWAITING_SETUP' then 1
      when 'READY' then 2
      else 3
    end,
    f.admission_date desc nulls last,
    f.student_name asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer)
  from public, anon;
grant execute on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer)
  to authenticated;

comment on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer) is
  'Campus-scoped Academics handover list. p_campus_id is required and is not defaulted. Wrong-campus and NULL campus confirmations are excluded. Errors: ACADEMICS_FORBIDDEN, ACADEMICS_VALIDATION, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN.';

create or replace function public.academics_get_admission_handover(
  p_confirmation_id uuid,
  p_campus_id uuid
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  linked_user_id uuid,
  resolved_user_id uuid,
  register_number_preview text,
  can_activate boolean,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  mapping_note text,
  campus_id uuid,
  awarding_university_name text,
  section_id uuid,
  handover_user_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  return query
  select
    c.id as confirmation_id,
    h.id as handover_id,
    coalesce(
      nullif(btrim(c.snapshot_applicant_name), ''),
      btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
    ) as student_name,
    c.admission_number,
    coalesce(c.snapshot_application_number, app.application_number) as application_number,
    a.email,
    a.mobile,
    coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
    coalesce(
      nullif(btrim(c.snapshot_programme_name), ''),
      p.name,
      o.code
    ) as programme_name,
    (c.confirmed_at at time zone 'UTC')::date as admission_date,
    c.status as admission_status,
    h.status as handover_status,
    public.academics_confirmed_intake_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code,
        a.email,
        public.academics_confirmed_intake_identity_conflict(c.institution_id, a.user_id, a.email, a.mobile)
      ) as workspace_status,
    (m.id is not null) as mapping_present,
    coalesce(ay.name, ay.code, b.code) as academic_year_label,
    sem.name as semester_name,
    sec.name as section_name,
    null::text as specialization_name,
    h.student_profile_id,
    a.user_id as linked_user_id,
    h.resolved_user_id,
    replace(c.admission_number, 'ISSM-ADMNO-', 'ISSM-REG-') as register_number_preview,
    (
      c.status = 'CONFIRMED'
      and c.awarding_university_id is not null
      and length(btrim(coalesce(a.email, ''))) > 0
      and not public.academics_confirmed_intake_identity_conflict(
        c.institution_id, a.user_id, a.email, a.mobile
      )
      and coalesce(h.failure_code, '') not like 'IDENTITY_%'
      and h.status is distinct from 'NEEDS_REVIEW'
      and h.status is distinct from 'FAILED'
      and (
        h.id is null
        or h.status in ('PENDING', 'NEEDS_RETRY')
      )
    ) as can_activate,
    h.failure_code,
    h.failure_reason,
    h.last_attempt_at,
    case
      when (
        public.academics_confirmed_intake_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code,
        a.email,
        public.academics_confirmed_intake_identity_conflict(c.institution_id, a.user_id, a.email, a.mobile)
      )
      ) = 'ACTIVATED' then 'Activated in Academics'
      when (
        public.academics_confirmed_intake_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code,
        a.email,
        public.academics_confirmed_intake_identity_conflict(c.institution_id, a.user_id, a.email, a.mobile)
      )
      ) = 'READY' then 'Ready for academic activation'
      when (
        public.academics_confirmed_intake_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code,
        a.email,
        public.academics_confirmed_intake_identity_conflict(c.institution_id, a.user_id, a.email, a.mobile)
      )
      ) = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when length(btrim(coalesce(a.email, ''))) = 0
        then 'Applicant email is required before activation'
      when public.academics_confirmed_intake_identity_conflict(
        c.institution_id, a.user_id, a.email, a.mobile
      )
       or coalesce(h.failure_code, '') like 'IDENTITY_%'
        then 'Student identity requires Admissions review'
      else coalesce(nullif(btrim(h.failure_reason), ''), 'Handover requires review')
    end as readiness_summary,
    case
      when m.id is not null then
        'This academic mapping applies to this admissions intake and may affect other students from the same intake.'
      else
        'Academic mapping for this admissions intake has not been completed. Contact Admissions Admin to configure this intake.'
    end as mapping_note,
    c.campus_id,
    coalesce(
      nullif(btrim(c.snapshot_awarding_university_name), ''),
      univ.name
    ) as awarding_university_name,
    coalesce(h.academic_section_id, m.section_id) as section_id,
    h.user_id as handover_user_id
  from public.admission_confirmations c
  join public.admission_applicants a
    on a.id = c.applicant_id
   and a.institution_id = c.institution_id
  join public.admission_applications app
    on app.id = c.application_id
   and app.institution_id = c.institution_id
  join public.admission_program_offerings o
    on o.id = c.admission_program_offering_id
   and o.institution_id = c.institution_id
  left join public.admission_student_handovers h
    on h.admission_confirmation_id = c.id
   and h.institution_id = c.institution_id
  left join public.admission_offering_academic_mappings m
    on m.admission_program_offering_id = c.admission_program_offering_id
   and m.institution_id = c.institution_id
   and m.status = 'ACTIVE'
   and m.campus_id = c.campus_id
   and m.awarding_university_id is not distinct from c.awarding_university_id
  left join public.programmes p
    on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
  left join public.batches b
    on b.id = coalesce(h.academic_batch_id, m.batch_id)
  left join public.academic_years ay
    on ay.id = b.academic_year_id
  left join public.semesters sem
    on sem.id = coalesce(h.academic_semester_id, m.semester_id)
  left join public.sections sec
    on sec.id = coalesce(h.academic_section_id, m.section_id)
  left join public.admission_awarding_universities univ
    on univ.id = c.awarding_university_id
   and univ.institution_id = c.institution_id
  where c.id = p_confirmation_id
    and c.institution_id = v_inst
    and c.campus_id = p_campus_id
    and c.campus_id is not null;
end;
$$;

revoke all on function public.academics_get_admission_handover(uuid, uuid)
  from public, anon;
grant execute on function public.academics_get_admission_handover(uuid, uuid)
  to authenticated;

comment on function public.academics_get_admission_handover(uuid, uuid) is
  'Campus-scoped Academics handover detail. Args: confirmation id, campus id. Wrong-campus and NULL campus rows return no row. Errors: ACADEMICS_FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN.';
