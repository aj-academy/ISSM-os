-- Narrow faculty participation on existing interview panels.
-- Reuses faculty_profiles.user_id and admission_interview_panel_assignments.
-- Does not create users, faculty rows, or admissions staff memberships.

alter table public.admission_interview_panel_assignments
  alter column staff_membership_id drop not null;

comment on column public.admission_interview_panel_assignments.staff_membership_id is
  'Admissions staff membership when the panelist is admissions staff. Null for an active faculty panelist, and null after membership removal so panel history is retained.';

create or replace function public.is_safe_https_meeting_url(p_url text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v text := btrim(coalesce(p_url, ''));
  lowered text := lower(v);
begin
  if v = '' or v ~ '[[:space:]]' then
    return false;
  end if;
  if lowered ~ '^(javascript|data|file|vbscript|blob|http):' then
    return false;
  end if;
  if lowered !~ '^https://' then
    return false;
  end if;
  if lowered ~ '^https://[^/@]+[:][^/@]*@' or lowered ~ '^https://[^/@]+@' then
    return false;
  end if;
  if lowered !~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?([:/?#].*)?$' then
    return false;
  end if;
  return true;
end;
$$;

revoke all on function public.is_safe_https_meeting_url(text) from public, anon;
grant execute on function public.is_safe_https_meeting_url(text) to authenticated;

create or replace function public.admission_interviews_enforce_meeting_link()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.meeting_link is null or btrim(new.meeting_link) = '' then
    new.meeting_link := null;
    return new;
  end if;
  if not public.is_safe_https_meeting_url(new.meeting_link) then
    raise exception 'ADMISSIONS_VALIDATION: meeting link must be a safe https URL';
  end if;
  new.meeting_link := btrim(new.meeting_link);
  return new;
end;
$$;

drop trigger if exists admission_interviews_enforce_meeting_link on public.admission_interviews;
create trigger admission_interviews_enforce_meeting_link
before insert or update of meeting_link on public.admission_interviews
for each row execute function public.admission_interviews_enforce_meeting_link();

create or replace function public.admission_interview_panel_assignments_enforce_participant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  -- Membership removal sets staff_membership_id to null on an existing staff row.
  -- That history update must not require a faculty profile.
  if tg_op = 'UPDATE'
    and new.user_id is not distinct from old.user_id
    and new.institution_id is not distinct from old.institution_id
    and old.staff_membership_id is not null
    and new.staff_membership_id is null
    and new.status is distinct from 'ACTIVE'
  then
    v_ok := true;
  elsif new.staff_membership_id is not null then
    select exists (
      select 1
      from public.admissions_staff_memberships m
      join public.users u on u.id = m.user_id
      where m.id = new.staff_membership_id
        and m.user_id = new.user_id
        and m.institution_id = new.institution_id
        and u.institution_id = m.institution_id
        and m.status = 'ACTIVE'
        and u.status = 'ACTIVE'
        and m.role_code in (
          'PANEL_MEMBER',
          'ADMISSIONS_ADMIN',
          'ADMISSIONS_MANAGER',
          'APPLICATION_REVIEWER'
        )
    ) into v_ok;
    if not v_ok then
      raise exception 'ADMISSIONS_VALIDATION: panel member is not an eligible active Admissions staff user';
    end if;
  else
    select exists (
      select 1
      from public.faculty_profiles fp
      join public.users u on u.id = fp.user_id
      where fp.user_id = new.user_id
        and fp.institution_id = new.institution_id
        and u.institution_id = fp.institution_id
        and fp.status = 'ACTIVE'
        and u.status = 'ACTIVE'
    ) into v_ok;
    if not v_ok then
      raise exception 'ADMISSIONS_VALIDATION: faculty member is not an active user in this institution';
    end if;
  end if;

  if new.status = 'ACTIVE' and exists (
    select 1
    from public.admission_interview_panel_assignments a
    join public.admission_interviews i on i.id = a.interview_id
    where a.user_id = new.user_id
      and a.institution_id = new.institution_id
      and a.status = 'ACTIVE'
      and i.status in ('SCHEDULED', 'IN_PROGRESS')
      and i.id <> new.interview_id
      and i.scheduled_at < (
        select s.scheduled_at + make_interval(mins => s.duration_minutes)
        from public.admission_interviews s
        where s.id = new.interview_id
      )
      and (
        select s.scheduled_at
        from public.admission_interviews s
        where s.id = new.interview_id
      ) < i.scheduled_at + make_interval(mins => i.duration_minutes)
  ) then
    raise exception 'ADMISSIONS_VALIDATION: panel member has an overlapping interview';
  end if;

  return new;
end;
$$;

drop trigger if exists admission_interview_panel_assignments_enforce_participant
  on public.admission_interview_panel_assignments;
create trigger admission_interview_panel_assignments_enforce_participant
before insert or update on public.admission_interview_panel_assignments
for each row execute function public.admission_interview_panel_assignments_enforce_participant();

revoke all on function public.admission_interview_panel_assignments_enforce_participant() from public, anon;

create or replace function public.is_active_institution_faculty(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    join public.users u on u.id = fp.user_id
    where fp.user_id = p_user_id
      and fp.institution_id = public.current_app_user_institution_id()
      and u.institution_id = fp.institution_id
      and fp.status = 'ACTIVE'
      and u.status = 'ACTIVE'
  );
$$;

revoke all on function public.is_active_institution_faculty(uuid) from public, anon;
grant execute on function public.is_active_institution_faculty(uuid) to authenticated;

create or replace function public.list_interview_faculty_candidates()
returns table (
  faculty_profile_id uuid,
  user_id uuid,
  full_name text,
  department text,
  designation text
)
language sql
stable
security definer
set search_path = public
as $$
  select fp.id, fp.user_id, fp.full_name, fp.department, fp.designation
  from public.faculty_profiles fp
  join public.users u on u.id = fp.user_id
  where public.is_admissions_interview_scheduler()
    and fp.institution_id = public.current_app_user_institution_id()
    and u.institution_id = fp.institution_id
    and fp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and fp.user_id is not null
  order by fp.full_name
  limit 200;
$$;

revoke all on function public.list_interview_faculty_candidates() from public, anon;
grant execute on function public.list_interview_faculty_candidates() to authenticated;

create or replace function public.list_my_faculty_interview_assignments()
returns table (
  interview_id uuid,
  scheduled_at timestamptz,
  duration_minutes integer,
  status text,
  meeting_link text,
  application_number text,
  programme_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    i.id,
    i.scheduled_at,
    i.duration_minutes,
    i.status,
    i.meeting_link,
    a.application_number,
    p.name
  from public.admission_interview_panel_assignments assignment
  join public.admission_interviews i
    on i.id = assignment.interview_id
   and i.institution_id = assignment.institution_id
  join public.admission_applications a
    on a.id = i.application_id
   and a.institution_id = i.institution_id
  left join public.admission_program_offerings offering
    on offering.id = a.admission_program_offering_id
   and offering.institution_id = a.institution_id
  left join public.programmes p
    on p.id = offering.programme_id
   and p.institution_id = offering.institution_id
  where assignment.user_id = auth.uid()
    and assignment.status = 'ACTIVE'
    and assignment.institution_id = public.current_app_user_institution_id()
    and public.is_active_institution_faculty(auth.uid())
  order by i.scheduled_at desc
  limit 30;
$$;

revoke all on function public.list_my_faculty_interview_assignments() from public, anon;
grant execute on function public.list_my_faculty_interview_assignments() to authenticated;

comment on function public.list_my_faculty_interview_assignments() is
  'Assigned interviews for the signed-in faculty user. Returns schedule, status, meeting link and application reference only.';

-- Replace panel eligibility inside the existing schedule function.
-- Assessment gates, attempt limits, overlap and minimum panel size stay in place.
create or replace function public.schedule_admission_interview(
  p_application_id uuid,
  p_interview_round_id uuid,
  p_scheduled_at timestamptz,
  p_mode text,
  p_venue text,
  p_meeting_link text,
  p_duration_minutes integer,
  p_panel_user_ids uuid[]
)
returns public.admission_interviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_round public.admission_interview_rounds%rowtype;
  v_review public.admission_eligibility_reviews%rowtype;
  v_map record;
  v_latest_result text;
  v_prior public.admission_interviews%rowtype;
  v_next integer;
  v_row public.admission_interviews%rowtype;
  v_user uuid;
  v_membership_id uuid;
  v_panel_count integer := 0;
  v_link text := nullif(btrim(coalesce(p_meeting_link, '')), '');
begin
  if not public.is_admissions_interview_scheduler() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_mode not in ('OFFLINE', 'ONLINE') then
    raise exception 'ADMISSIONS_VALIDATION: interview mode must be OFFLINE or ONLINE';
  end if;
  if p_mode = 'OFFLINE' and length(btrim(coalesce(p_venue, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: venue is required for offline interviews';
  end if;
  if p_mode = 'ONLINE' and v_link is null then
    raise exception 'ADMISSIONS_VALIDATION: meeting link is required for online interviews';
  end if;
  if v_link is not null and not public.is_safe_https_meeting_url(v_link) then
    raise exception 'ADMISSIONS_VALIDATION: meeting link must be a safe https URL';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  select * into v_round
  from public.admission_interview_rounds
  where id = p_interview_round_id
    and institution_id = v_inst
  for update;
  if not found or v_round.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: interview round is not active';
  end if;
  if v_round.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
    raise exception 'ADMISSIONS_VALIDATION: interview round does not belong to this application offering';
  end if;

  select * into v_review
  from public.admission_eligibility_reviews
  where application_id = p_application_id
    and institution_id = v_inst;
  if not found or v_review.status not in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE') then
    raise exception 'ADMISSIONS_VALIDATION: interview requires ELIGIBLE or CONDITIONALLY_ELIGIBLE status';
  end if;

  for v_map in
    select pa.id, pa.maximum_attempts, pa.requirement_level
    from public.admission_program_assessments pa
    where pa.institution_id = v_inst
      and pa.admission_program_offering_id = v_app.admission_program_offering_id
      and pa.status = 'ACTIVE'
      and pa.requirement_level = 'REQUIRED'
  loop
    select a.result into v_latest_result
    from public.admission_assessment_attempts a
    where a.application_id = p_application_id
      and a.program_assessment_id = v_map.id
      and a.institution_id = v_inst
      and a.attempt_status = 'COMPLETED'
    order by a.attempt_number desc
    limit 1;
    if v_latest_result is distinct from 'PASS' then
      raise exception 'ADMISSIONS_VALIDATION: required assessment must be PASS before interview';
    end if;
  end loop;

  if v_round.round_order > 1 then
    select i.* into v_prior
    from public.admission_interviews i
    join public.admission_interview_rounds r
      on r.id = i.interview_round_id
     and r.institution_id = i.institution_id
    where i.application_id = p_application_id
      and i.institution_id = v_inst
      and r.admission_program_offering_id = v_round.admission_program_offering_id
      and r.round_order = v_round.round_order - 1
      and r.status = 'ACTIVE'
      and i.status = 'COMPLETED'
    order by i.attempt_number desc
    limit 1;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: previous interview round must be completed first';
    end if;
    if v_prior.final_recommendation = 'NOT_RECOMMENDED' then
      raise exception 'ADMISSIONS_VALIDATION: previous interview round was not recommended';
    end if;
  end if;

  if exists (
    select 1 from public.admission_interviews i
    where i.application_id = p_application_id
      and i.interview_round_id = p_interview_round_id
      and i.institution_id = v_inst
      and i.status in ('SCHEDULED', 'IN_PROGRESS')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: an active interview already exists for this round';
  end if;

  select coalesce(max(i.attempt_number), 0) + 1 into v_next
  from public.admission_interviews i
  where i.application_id = p_application_id
    and i.interview_round_id = p_interview_round_id
    and i.institution_id = v_inst;

  if v_next > v_round.maximum_attempts then
    raise exception 'ADMISSIONS_VALIDATION: maximum interview attempts (%) already used',
      v_round.maximum_attempts;
  end if;

  insert into public.admission_interviews (
    institution_id, application_id, interview_round_id, attempt_number,
    scheduled_at, duration_minutes, mode, venue, meeting_link, status,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, p_interview_round_id, v_next,
    p_scheduled_at,
    coalesce(nullif(p_duration_minutes, 0), v_round.duration_minutes),
    p_mode,
    nullif(btrim(coalesce(p_venue, '')), ''),
    v_link,
    'SCHEDULED',
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  if p_panel_user_ids is not null then
    foreach v_user in array p_panel_user_ids loop
      v_membership_id := null;
      select m.id into v_membership_id
      from public.admissions_staff_memberships m
      join public.users u on u.id = m.user_id
      where m.user_id = v_user
        and m.institution_id = v_inst
        and u.institution_id = m.institution_id
        and m.status = 'ACTIVE'
        and u.status = 'ACTIVE'
        and m.role_code in (
          'PANEL_MEMBER',
          'ADMISSIONS_ADMIN',
          'ADMISSIONS_MANAGER',
          'APPLICATION_REVIEWER'
        );

      if v_membership_id is null and not exists (
        select 1
        from public.faculty_profiles fp
        join public.users u on u.id = fp.user_id
        where fp.user_id = v_user
          and fp.institution_id = v_inst
          and u.institution_id = fp.institution_id
          and fp.status = 'ACTIVE'
          and u.status = 'ACTIVE'
      ) then
        raise exception 'ADMISSIONS_VALIDATION: panel member is not an eligible staff user or active faculty member';
      end if;

      if exists (
        select 1
        from public.admission_interview_panel_assignments a
        join public.admission_interviews i on i.id = a.interview_id
        where a.user_id = v_user
          and a.institution_id = v_inst
          and a.status = 'ACTIVE'
          and i.status in ('SCHEDULED', 'IN_PROGRESS')
          and i.id <> v_row.id
          and i.scheduled_at < v_row.scheduled_at + make_interval(mins => v_row.duration_minutes)
          and v_row.scheduled_at < i.scheduled_at + make_interval(mins => i.duration_minutes)
      ) then
        raise exception 'ADMISSIONS_VALIDATION: panel member has an overlapping interview';
      end if;

      insert into public.admission_interview_panel_assignments (
        institution_id, interview_id, user_id, staff_membership_id, status, assigned_by
      ) values (
        v_inst, v_row.id, v_user, v_membership_id, 'ACTIVE', auth.uid()
      );
      v_panel_count := v_panel_count + 1;
    end loop;
  end if;

  if v_panel_count < v_round.minimum_panel_size then
    raise exception 'ADMISSIONS_VALIDATION: at least % panel member(s) required',
      v_round.minimum_panel_size;
  end if;

  insert into public.admission_interview_events (
    institution_id, interview_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'INTERVIEW_SCHEDULED', null, 'SCHEDULED', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'INTERVIEW_SCHEDULED',
    'ADMISSION_INTERVIEW',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'interview_round_id', v_row.interview_round_id,
      'attempt_number', v_row.attempt_number,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.schedule_admission_interview(
  uuid, uuid, timestamptz, text, text, text, integer, uuid[]
) from public, anon;
grant execute on function public.schedule_admission_interview(
  uuid, uuid, timestamptz, text, text, text, integer, uuid[]
) to authenticated;
