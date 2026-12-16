-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 3: Shared Admissions Calendar
-- & Bidirectional Academic Timetable Conflict Protection)
--
-- 1. Minimal shared scheduling structures:
--    - admission_calendar_settings (configurable buffer minutes, slot presets)
--    - admission_staff_availability_rules (working hours & breaks per weekday)
--    - admission_staff_unavailability (leave, breaks, ad-hoc unavailable periods)
--    - Additive duration_minutes / buffer_minutes on canonical discussion/interview tables
-- 2. Transactional conflict protection via pg_advisory_xact_lock aligned with
--    Timetable Tier-3 faculty locks (preventing races & deadlocks).
-- 3. Bidirectional Academic Timetable conflict guard so creating/publishing/rescheduling
--    academic classes cannot collide with scheduled admission interviews.
-- =============================================================================

create table if not exists public.admission_calendar_settings (
  institution_id uuid primary key references public.institutions (id) on delete cascade,
  default_buffer_minutes integer not null default 10 check (default_buffer_minutes between 0 and 120),
  allowed_slot_durations integer[] not null default '{30,40}',
  allow_custom_duration boolean not null default true,
  timezone text not null default 'Asia/Kolkata',
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.admission_calendar_settings enable row level security;
alter table public.admission_calendar_settings force row level security;
revoke all on table public.admission_calendar_settings from public, anon, authenticated;
grant select, insert, update on table public.admission_calendar_settings to authenticated;

drop policy if exists admission_calendar_settings_select on public.admission_calendar_settings;
create policy admission_calendar_settings_select
  on public.admission_calendar_settings for select to authenticated
  using (institution_id = public.current_app_user_institution_id());

drop policy if exists admission_calendar_settings_write on public.admission_calendar_settings;
create policy admission_calendar_settings_write
  on public.admission_calendar_settings for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_portfolio_admin()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_portfolio_admin()
  );

create table if not exists public.admission_staff_availability_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  rule_type text not null check (rule_type in ('WORKING_HOURS', 'BREAK')),
  day_of_week smallint not null check (day_of_week between 1 and 7),
  start_time time not null,
  end_time time not null,
  effective_from date,
  effective_to date,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_staff_availability_rules_time_check check (end_time > start_time)
);

create index if not exists admission_staff_availability_rules_lookup_idx
  on public.admission_staff_availability_rules (institution_id, user_id, day_of_week)
  where status = 'ACTIVE';

alter table public.admission_staff_availability_rules enable row level security;
alter table public.admission_staff_availability_rules force row level security;
revoke all on table public.admission_staff_availability_rules from public, anon, authenticated;
grant select, insert, update on table public.admission_staff_availability_rules to authenticated;

drop policy if exists admission_staff_availability_rules_select on public.admission_staff_availability_rules;
create policy admission_staff_availability_rules_select
  on public.admission_staff_availability_rules for select to authenticated
  using (institution_id = public.current_app_user_institution_id());

drop policy if exists admission_staff_availability_rules_write on public.admission_staff_availability_rules;
create policy admission_staff_availability_rules_write
  on public.admission_staff_availability_rules for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (user_id = auth.uid() or public.is_admissions_portfolio_admin())
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (user_id = auth.uid() or public.is_admissions_portfolio_admin())
  );

create table if not exists public.admission_staff_unavailability (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  reason_type text not null default 'UNAVAILABLE'
    check (reason_type in ('LEAVE', 'BREAK', 'UNAVAILABLE', 'MEETING')),
  start_at timestamptz not null,
  end_at timestamptz not null,
  notes text,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'CANCELLED')),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_staff_unavailability_range_check check (end_at > start_at)
);

create index if not exists admission_staff_unavailability_lookup_idx
  on public.admission_staff_unavailability (institution_id, user_id, start_at, end_at)
  where status = 'ACTIVE';

alter table public.admission_staff_unavailability enable row level security;
alter table public.admission_staff_unavailability force row level security;
revoke all on table public.admission_staff_unavailability from public, anon, authenticated;
grant select, insert, update on table public.admission_staff_unavailability to authenticated;

drop policy if exists admission_staff_unavailability_select on public.admission_staff_unavailability;
create policy admission_staff_unavailability_select
  on public.admission_staff_unavailability for select to authenticated
  using (institution_id = public.current_app_user_institution_id());

drop policy if exists admission_staff_unavailability_write on public.admission_staff_unavailability;
create policy admission_staff_unavailability_write
  on public.admission_staff_unavailability for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (user_id = auth.uid() or public.is_admissions_portfolio_admin())
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (user_id = auth.uid() or public.is_admissions_portfolio_admin())
  );

-- Additive duration & buffer columns on canonical scheduling records
alter table public.admission_interviews
  add column if not exists buffer_minutes integer not null default 0
    check (buffer_minutes between 0 and 120);

alter table public.admission_counsellor_discussions
  add column if not exists duration_minutes integer not null default 30
    check (duration_minutes between 10 and 240),
  add column if not exists buffer_minutes integer not null default 0
    check (buffer_minutes between 0 and 120);

alter table public.admission_fee_discussions
  add column if not exists duration_minutes integer not null default 30
    check (duration_minutes between 10 and 240),
  add column if not exists buffer_minutes integer not null default 0
    check (buffer_minutes between 0 and 120);

-- Indexes to keep calendar range & conflict checks fast under 10,000+ applications
create index if not exists admission_interviews_calendar_range_idx
  on public.admission_interviews (institution_id, scheduled_at)
  where status in ('SCHEDULED', 'IN_PROGRESS');

create index if not exists admission_counsellor_discussions_calendar_range_idx
  on public.admission_counsellor_discussions (institution_id, scheduled_at)
  where status = 'SCHEDULED' and scheduled_at is not null;

create index if not exists admission_fee_discussions_calendar_range_idx
  on public.admission_fee_discussions (institution_id, scheduled_at)
  where status = 'SCHEDULED' and scheduled_at is not null;

-- ---------------------------------------------------------------------------
-- Helper: Resolve institution timezone (defaults to Asia/Kolkata)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_institution_timezone(p_institution_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.timezone from public.admission_calendar_settings s where s.institution_id = p_institution_id),
    'Asia/Kolkata'
  );
$$;

revoke all on function public.admissions_institution_timezone(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Unified Transactional Conflict Engine (pg_advisory_xact_lock aligned with Timetable Tier-3)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_assert_scheduling_conflicts(
  p_institution_id uuid,
  p_staff_user_ids uuid[],
  p_application_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_buffer_minutes integer default 0,
  p_exclude_kind text default null,
  p_exclude_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_buf integer := greatest(0, least(coalesce(p_buffer_minutes, 0), 120));
  v_buf_start timestamptz := p_start_at - make_interval(mins => v_buf);
  v_buf_end timestamptz := p_end_at + make_interval(mins => v_buf);
  v_tz text := public.admissions_institution_timezone(p_institution_id);
  v_local_date date := (p_start_at at time zone v_tz)::date;
  v_local_dow smallint := extract(isodow from (p_start_at at time zone v_tz))::smallint;
  v_local_start time := (p_start_at at time zone v_tz)::time;
  v_local_end time := (p_end_at at time zone v_tz)::time;
  v_applicant_id uuid;
  v_staff_id uuid;
  v_faculty_profile_id uuid;
  v_has_working_hours boolean;
begin
  if p_start_at is null or p_end_at is null or p_end_at <= p_start_at then
    raise exception 'ADMISSIONS_VALIDATION: end time must be after start time';
  end if;

  if p_application_id is not null then
    select applicant_id into v_applicant_id
    from public.admission_applications
    where id = p_application_id
      and institution_id = p_institution_id;
  end if;

  -- 1. Acquire Timetable Tier-3 faculty locks in ascending faculty_profile_id order
  if p_staff_user_ids is not null then
    for v_faculty_profile_id in
      select distinct fp.id
      from public.faculty_profiles fp
      where fp.institution_id = p_institution_id
        and fp.user_id = any(p_staff_user_ids)
      order by fp.id
    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_institution_id::text || ':timetable:faculty:' || v_faculty_profile_id::text, 0)
      );
    end loop;

    -- 2. Acquire Admissions staff user locks in ascending user_id order
    for v_staff_id in
      select distinct u_id
      from pg_catalog.unnest(p_staff_user_ids) as t(u_id)
      where u_id is not null
      order by u_id
    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_institution_id::text || ':admissions:staff:' || v_staff_id::text, 0)
      );
    end loop;
  end if;

  -- 3. Acquire Applicant lock
  if v_applicant_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(p_institution_id::text || ':admissions:applicant:' || v_applicant_id::text, 0)
    );
  end if;

  -- 4. Applicant overlap checks (interviews, counsellor discussions, fee discussions)
  if v_applicant_id is not null then
    if exists (
      select 1
      from public.admission_interviews i
      join public.admission_applications a on a.id = i.application_id
      where i.institution_id = p_institution_id
        and a.applicant_id = v_applicant_id
        and i.status in ('SCHEDULED', 'IN_PROGRESS')
        and not (p_exclude_kind = 'INTERVIEW' and i.id = p_exclude_id)
        and tstzrange(
              i.scheduled_at - make_interval(mins => coalesce(i.buffer_minutes, 0)),
              i.scheduled_at + make_interval(mins => i.duration_minutes + coalesce(i.buffer_minutes, 0)),
              '[)'
            ) && tstzrange(v_buf_start, v_buf_end, '[)')
    ) then
      raise exception using
        errcode = '23P01',
        message = 'ADMISSIONS_CONFLICT: applicant already has an overlapping interview appointment';
    end if;

    if exists (
      select 1
      from public.admission_counsellor_discussions cd
      join public.admission_applications a on a.id = cd.application_id
      where cd.institution_id = p_institution_id
        and a.applicant_id = v_applicant_id
        and cd.status = 'SCHEDULED'
        and cd.scheduled_at is not null
        and not (p_exclude_kind = 'COUNSELLING' and cd.id = p_exclude_id)
        and tstzrange(
              cd.scheduled_at - make_interval(mins => coalesce(cd.buffer_minutes, 0)),
              cd.scheduled_at + make_interval(mins => coalesce(cd.duration_minutes, 30) + coalesce(cd.buffer_minutes, 0)),
              '[)'
            ) && tstzrange(v_buf_start, v_buf_end, '[)')
    ) then
      raise exception using
        errcode = '23P01',
        message = 'ADMISSIONS_CONFLICT: applicant already has an overlapping counsellor discussion';
    end if;

    if exists (
      select 1
      from public.admission_fee_discussions fd
      join public.admission_applications a on a.id = fd.application_id
      where fd.institution_id = p_institution_id
        and a.applicant_id = v_applicant_id
        and fd.status = 'SCHEDULED'
        and fd.scheduled_at is not null
        and not (p_exclude_kind = 'FEE_DISCUSSION' and fd.id = p_exclude_id)
        and tstzrange(
              fd.scheduled_at - make_interval(mins => coalesce(fd.buffer_minutes, 0)),
              fd.scheduled_at + make_interval(mins => coalesce(fd.duration_minutes, 30) + coalesce(fd.buffer_minutes, 0)),
              '[)'
            ) && tstzrange(v_buf_start, v_buf_end, '[)')
    ) then
      raise exception using
        errcode = '23P01',
        message = 'ADMISSIONS_CONFLICT: applicant already has an overlapping fee discussion';
    end if;
  end if;

  -- 5. Staff overlap & availability checks
  if p_staff_user_ids is not null then
    for v_staff_id in
      select distinct u_id
      from pg_catalog.unnest(p_staff_user_ids) as t(u_id)
      where u_id is not null
    loop
      -- 5a. Existing interviews
      if exists (
        select 1
        from public.admission_interview_panel_assignments pa
        join public.admission_interviews i on i.id = pa.interview_id
        where pa.institution_id = p_institution_id
          and pa.user_id = v_staff_id
          and pa.status = 'ACTIVE'
          and i.status in ('SCHEDULED', 'IN_PROGRESS')
          and not (p_exclude_kind = 'INTERVIEW' and i.id = p_exclude_id)
          and tstzrange(
                i.scheduled_at - make_interval(mins => coalesce(i.buffer_minutes, 0)),
                i.scheduled_at + make_interval(mins => i.duration_minutes + coalesce(i.buffer_minutes, 0)),
                '[)'
              ) && tstzrange(v_buf_start, v_buf_end, '[)')
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: selected staff member already has an overlapping interview';
      end if;

      -- 5b. Existing counsellor discussions
      if exists (
        select 1
        from public.admission_counsellor_discussions cd
        where cd.institution_id = p_institution_id
          and coalesce(cd.discussed_by, cd.updated_by, cd.created_by) = v_staff_id
          and cd.status = 'SCHEDULED'
          and cd.scheduled_at is not null
          and not (p_exclude_kind = 'COUNSELLING' and cd.id = p_exclude_id)
          and tstzrange(
                cd.scheduled_at - make_interval(mins => coalesce(cd.buffer_minutes, 0)),
                cd.scheduled_at + make_interval(mins => coalesce(cd.duration_minutes, 30) + coalesce(cd.buffer_minutes, 0)),
                '[)'
              ) && tstzrange(v_buf_start, v_buf_end, '[)')
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: selected staff member already has an overlapping counsellor discussion';
      end if;

      -- 5c. Existing fee discussions
      if exists (
        select 1
        from public.admission_fee_discussions fd
        where fd.institution_id = p_institution_id
          and coalesce(fd.discussed_by, fd.updated_by, fd.created_by) = v_staff_id
          and fd.status = 'SCHEDULED'
          and fd.scheduled_at is not null
          and not (p_exclude_kind = 'FEE_DISCUSSION' and fd.id = p_exclude_id)
          and tstzrange(
                fd.scheduled_at - make_interval(mins => coalesce(fd.buffer_minutes, 0)),
                fd.scheduled_at + make_interval(mins => coalesce(fd.duration_minutes, 30) + coalesce(fd.buffer_minutes, 0)),
                '[)'
              ) && tstzrange(v_buf_start, v_buf_end, '[)')
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: selected staff member already has an overlapping fee discussion';
      end if;

      -- 5d. Staff leave / unavailability
      if exists (
        select 1
        from public.admission_staff_unavailability u
        where u.institution_id = p_institution_id
          and u.user_id = v_staff_id
          and u.status = 'ACTIVE'
          and tstzrange(u.start_at, u.end_at, '[)') && tstzrange(p_start_at, p_end_at, '[)')
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: selected staff member is on leave or marked unavailable during this slot';
      end if;

      -- 5e. Configured breaks and working hours (only enforced if rules exist for this staff user)
      if exists (
        select 1
        from public.admission_staff_availability_rules r
        where r.institution_id = p_institution_id
          and r.user_id = v_staff_id
          and r.status = 'ACTIVE'
          and r.rule_type = 'BREAK'
          and r.day_of_week = v_local_dow
          and (r.effective_from is null or r.effective_from <= v_local_date)
          and (r.effective_to is null or r.effective_to >= v_local_date)
          and public.timetable_times_overlap(r.start_time, r.end_time, v_local_start, v_local_end)
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: slot overlaps with the staff member''s configured break';
      end if;

      select exists (
        select 1
        from public.admission_staff_availability_rules r
        where r.institution_id = p_institution_id
          and r.user_id = v_staff_id
          and r.status = 'ACTIVE'
          and r.rule_type = 'WORKING_HOURS'
          and (r.effective_from is null or r.effective_from <= v_local_date)
          and (r.effective_to is null or r.effective_to >= v_local_date)
      ) into v_has_working_hours;

      if v_has_working_hours and not exists (
        select 1
        from public.admission_staff_availability_rules r
        where r.institution_id = p_institution_id
          and r.user_id = v_staff_id
          and r.status = 'ACTIVE'
          and r.rule_type = 'WORKING_HOURS'
          and r.day_of_week = v_local_dow
          and (r.effective_from is null or r.effective_from <= v_local_date)
          and (r.effective_to is null or r.effective_to >= v_local_date)
          and v_local_start >= r.start_time
          and v_local_end <= r.end_time
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: slot falls outside the staff member''s configured working hours';
      end if;

      -- 5f. Academic timetable published classes (respecting CANCELLED & RESCHEDULED exceptions)
      if exists (
        select 1
        from public.faculty_profiles fp
        join public.faculty_assignments fa
          on fa.faculty_profile_id = fp.id
         and fa.institution_id = p_institution_id
        join public.timetable_entries te
          on te.faculty_assignment_id = fa.id
         and te.institution_id = p_institution_id
         and te.status = 'PUBLISHED'
        left join public.timetable_exceptions ex
          on ex.timetable_entry_id = te.id
         and ex.institution_id = p_institution_id
         and ex.exception_date = v_local_date
        where fp.institution_id = p_institution_id
          and fp.user_id = v_staff_id
          and coalesce(ex.type, '') <> 'CANCELLED'
          and (
            (te.schedule_type = 'ONE_OFF' and te.specific_date = v_local_date)
            or (
              te.schedule_type = 'WEEKLY'
              and te.day_of_week = v_local_dow
              and (te.effective_from is null or te.effective_from <= v_local_date)
              and (te.effective_to is null or te.effective_to >= v_local_date)
            )
          )
          and public.timetable_times_overlap(
                coalesce(case when ex.type = 'RESCHEDULED' then ex.new_start_time end, te.start_time),
                coalesce(case when ex.type = 'RESCHEDULED' then ex.new_end_time end, te.end_time),
                v_local_start,
                v_local_end
              )
      ) then
        raise exception using
          errcode = '23P01',
          message = 'ADMISSIONS_CONFLICT: selected faculty member has a published academic class during this slot';
      end if;
    end loop;
  end if;
end;
$$;

revoke all on function public.admissions_assert_scheduling_conflicts(uuid, uuid[], uuid, timestamptz, timestamptz, integer, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Triggers wiring admissions scheduling records into the unified conflict guard
-- ---------------------------------------------------------------------------
create or replace function public.admissions_interview_panel_conflict_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_interview public.admission_interviews%rowtype;
begin
  if new.status <> 'ACTIVE' then
    return new;
  end if;

  select * into v_interview
  from public.admission_interviews
  where id = new.interview_id
    and institution_id = new.institution_id;

  if not found or v_interview.status not in ('SCHEDULED', 'IN_PROGRESS') then
    return new;
  end if;

  perform public.admissions_assert_scheduling_conflicts(
    v_interview.institution_id,
    array[new.user_id],
    v_interview.application_id,
    v_interview.scheduled_at,
    v_interview.scheduled_at + make_interval(mins => v_interview.duration_minutes),
    coalesce(v_interview.buffer_minutes, 0),
    'INTERVIEW',
    v_interview.id
  );

  return new;
end;
$$;

revoke all on function public.admissions_interview_panel_conflict_trigger()
  from public, anon, authenticated;

drop trigger if exists zz_admission_interview_panel_conflict_guard
  on public.admission_interview_panel_assignments;
create trigger zz_admission_interview_panel_conflict_guard
  after insert or update of status, user_id on public.admission_interview_panel_assignments
  for each row
  execute function public.admissions_interview_panel_conflict_trigger();

create or replace function public.admissions_interview_reschedule_conflict_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_panel uuid[];
begin
  if new.status not in ('SCHEDULED', 'IN_PROGRESS') then
    return new;
  end if;

  select array_agg(pa.user_id) into v_panel
  from public.admission_interview_panel_assignments pa
  where pa.interview_id = new.id
    and pa.institution_id = new.institution_id
    and pa.status = 'ACTIVE';

  perform public.admissions_assert_scheduling_conflicts(
    new.institution_id,
    v_panel,
    new.application_id,
    new.scheduled_at,
    new.scheduled_at + make_interval(mins => new.duration_minutes),
    coalesce(new.buffer_minutes, 0),
    'INTERVIEW',
    new.id
  );

  return new;
end;
$$;

revoke all on function public.admissions_interview_reschedule_conflict_trigger()
  from public, anon, authenticated;

drop trigger if exists zz_admission_interview_reschedule_conflict_guard
  on public.admission_interviews;
create trigger zz_admission_interview_reschedule_conflict_guard
  after update of scheduled_at, duration_minutes, buffer_minutes, status on public.admission_interviews
  for each row
  execute function public.admissions_interview_reschedule_conflict_trigger();

create or replace function public.admissions_discussion_conflict_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := coalesce(new.discussed_by, new.updated_by, new.created_by);
  v_kind text := case
    when tg_table_name = 'admission_fee_discussions' then 'FEE_DISCUSSION'
    else 'COUNSELLING'
  end;
begin
  if new.status <> 'SCHEDULED' or new.scheduled_at is null then
    return new;
  end if;

  perform public.admissions_assert_scheduling_conflicts(
    new.institution_id,
    case when v_staff is not null then array[v_staff] else null end,
    new.application_id,
    new.scheduled_at,
    new.scheduled_at + make_interval(mins => coalesce(new.duration_minutes, 30)),
    coalesce(new.buffer_minutes, 0),
    v_kind,
    new.id
  );

  return new;
end;
$$;

revoke all on function public.admissions_discussion_conflict_trigger()
  from public, anon, authenticated;

drop trigger if exists zz_admission_counsellor_discussion_conflict_guard
  on public.admission_counsellor_discussions;
create trigger zz_admission_counsellor_discussion_conflict_guard
  after insert or update of scheduled_at, duration_minutes, buffer_minutes, status, discussed_by
  on public.admission_counsellor_discussions
  for each row
  execute function public.admissions_discussion_conflict_trigger();

drop trigger if exists zz_admission_fee_discussion_conflict_guard
  on public.admission_fee_discussions;
create trigger zz_admission_fee_discussion_conflict_guard
  after insert or update of scheduled_at, duration_minutes, buffer_minutes, status, discussed_by
  on public.admission_fee_discussions
  for each row
  execute function public.admissions_discussion_conflict_trigger();

-- ---------------------------------------------------------------------------
-- Bidirectional Academic Timetable Conflict Guard:
-- Prevents publishing or rescheduling an academic class that collides with a
-- faculty member's scheduled admission interview.
-- ---------------------------------------------------------------------------
create or replace function public.timetable_assert_no_interview_conflict(
  p_institution_id uuid,
  p_faculty_profile_id uuid,
  p_schedule_type text,
  p_day_of_week smallint,
  p_specific_date date,
  p_effective_from date,
  p_effective_to date,
  p_start_time time,
  p_end_time time
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid;
  v_tz text := public.admissions_institution_timezone(p_institution_id);
begin
  if p_faculty_profile_id is null then
    return;
  end if;

  select fp.user_id into v_user_id
  from public.faculty_profiles fp
  where fp.id = p_faculty_profile_id
    and fp.institution_id = p_institution_id;

  if v_user_id is null then
    return;
  end if;

  -- Acquire Timetable Tier-3 faculty lock (idempotent if already held by timetable validator)
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_institution_id::text || ':timetable:faculty:' || p_faculty_profile_id::text, 0)
  );

  if exists (
    select 1
    from public.admission_interview_panel_assignments pa
    join public.admission_interviews i on i.id = pa.interview_id
    where pa.institution_id = p_institution_id
      and pa.user_id = v_user_id
      and pa.status = 'ACTIVE'
      and i.status in ('SCHEDULED', 'IN_PROGRESS')
      and (
        (
          p_schedule_type = 'ONE_OFF'
          and (i.scheduled_at at time zone v_tz)::date = p_specific_date
        )
        or (
          p_schedule_type = 'WEEKLY'
          and extract(isodow from (i.scheduled_at at time zone v_tz))::smallint = p_day_of_week
          and (p_effective_from is null or (i.scheduled_at at time zone v_tz)::date >= p_effective_from)
          and (p_effective_to is null or (i.scheduled_at at time zone v_tz)::date <= p_effective_to)
        )
      )
      and public.timetable_times_overlap(
            p_start_time,
            p_end_time,
            (i.scheduled_at at time zone v_tz)::time,
            ((i.scheduled_at + make_interval(mins => i.duration_minutes)) at time zone v_tz)::time
          )
  ) then
    raise exception using
      errcode = '23P01',
      message = 'TIMETABLE_INTERVIEW_CONFLICT: faculty member has a scheduled admission interview during this academic class slot';
  end if;
end;
$$;

revoke all on function public.timetable_assert_no_interview_conflict(uuid, uuid, text, smallint, date, date, date, time, time)
  from public, anon, authenticated;

create or replace function public.timetable_entries_interview_conflict_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_faculty_profile_id uuid;
begin
  if new.status <> 'PUBLISHED' then
    return new;
  end if;

  select fa.faculty_profile_id into v_faculty_profile_id
  from public.faculty_assignments fa
  where fa.id = new.faculty_assignment_id
    and fa.institution_id = new.institution_id;

  perform public.timetable_assert_no_interview_conflict(
    new.institution_id,
    v_faculty_profile_id,
    new.schedule_type,
    new.day_of_week,
    new.specific_date,
    new.effective_from,
    new.effective_to,
    new.start_time,
    new.end_time
  );

  return new;
end;
$$;

revoke all on function public.timetable_entries_interview_conflict_trigger()
  from public, anon, authenticated;

drop trigger if exists zz_timetable_entries_interview_conflict_guard
  on public.timetable_entries;
create trigger zz_timetable_entries_interview_conflict_guard
  after insert or update of status, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, faculty_assignment_id
  on public.timetable_entries
  for each row
  execute function public.timetable_entries_interview_conflict_trigger();

create or replace function public.timetable_exceptions_interview_conflict_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_faculty_profile_id uuid;
  v_entry public.timetable_entries%rowtype;
begin
  if new.type <> 'RESCHEDULED' then
    return new;
  end if;

  select * into v_entry
  from public.timetable_entries
  where id = new.timetable_entry_id
    and institution_id = new.institution_id;

  if not found or v_entry.status <> 'PUBLISHED' then
    return new;
  end if;

  select fa.faculty_profile_id into v_faculty_profile_id
  from public.faculty_assignments fa
  where fa.id = v_entry.faculty_assignment_id
    and fa.institution_id = new.institution_id;

  perform public.timetable_assert_no_interview_conflict(
    new.institution_id,
    v_faculty_profile_id,
    'ONE_OFF',
    null,
    new.exception_date,
    null,
    null,
    coalesce(new.new_start_time, v_entry.start_time),
    coalesce(new.new_end_time, v_entry.end_time)
  );

  return new;
end;
$$;

revoke all on function public.timetable_exceptions_interview_conflict_trigger()
  from public, anon, authenticated;

drop trigger if exists zz_timetable_exceptions_interview_conflict_guard
  on public.timetable_exceptions;
create trigger zz_timetable_exceptions_interview_conflict_guard
  after insert or update of type, exception_date, new_start_time, new_end_time
  on public.timetable_exceptions
  for each row
  execute function public.timetable_exceptions_interview_conflict_trigger();
