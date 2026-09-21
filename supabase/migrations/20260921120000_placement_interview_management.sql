-- ISSM College OS
-- Placement Phase 8 Step 1: Interview Management (operations under existing P7 stages)
-- Additive only. Does not invent Placement Head / Placement Officer database roles.
-- Does not implement Final Selection, Offers, Joining, notifications, or UI.
-- Does not auto-write placement_selection_decisions.
-- Mutations via SECURITY DEFINER RPCs only.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.placement_interview_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  title text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  mode text not null,
  venue text,
  meeting_url text,
  joining_instructions text,
  status text not null default 'DRAFT',
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_interview_sessions_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_interview_sessions_stage_institution_fkey
    foreign key (stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_interview_sessions_mode_check check (
    mode in ('IN_PERSON', 'ONLINE', 'PHONE')
  ),
  constraint placement_interview_sessions_status_check check (
    status in ('DRAFT', 'SCHEDULED', 'CANCELLED')
  ),
  constraint placement_interview_sessions_window_check check (ends_at > starts_at),
  constraint placement_interview_sessions_title_len_check check (
    title is null or char_length(title) <= 160
  ),
  constraint placement_interview_sessions_venue_len_check check (
    venue is null or char_length(venue) <= 240
  ),
  constraint placement_interview_sessions_meeting_url_len_check check (
    meeting_url is null or char_length(meeting_url) <= 500
  ),
  constraint placement_interview_sessions_instructions_len_check check (
    joining_instructions is null or char_length(joining_instructions) <= 4000
  ),
  constraint placement_interview_sessions_cancel_reason_len_check check (
    cancellation_reason is null or char_length(cancellation_reason) <= 500
  )
);

create unique index placement_interview_sessions_id_institution_uidx
  on public.placement_interview_sessions (id, institution_id);
create index placement_interview_sessions_institution_stage_idx
  on public.placement_interview_sessions (institution_id, stage_id, starts_at);
create index placement_interview_sessions_institution_drive_idx
  on public.placement_interview_sessions (institution_id, drive_id);

comment on table public.placement_interview_sessions is
  'Phase 8 interview sitting under an existing P7 selection stage. Not a parallel pipeline.';

create trigger placement_interview_sessions_set_updated_at
before update on public.placement_interview_sessions
for each row execute function public.set_updated_at();

create table public.placement_interview_panelists (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  session_id uuid not null references public.placement_interview_sessions (id) on delete restrict,
  full_name text not null,
  designation text,
  organization text,
  interviewer_type text not null,
  email text,
  phone text,
  sort_order integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_interview_panelists_session_institution_fkey
    foreign key (session_id, institution_id)
    references public.placement_interview_sessions (id, institution_id)
    on delete restrict,
  constraint placement_interview_panelists_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_interview_panelists_stage_institution_fkey
    foreign key (stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_interview_panelists_type_check check (
    interviewer_type in ('COMPANY', 'INTERNAL', 'EXTERNAL')
  ),
  constraint placement_interview_panelists_name_not_blank check (
    length(btrim(full_name)) > 0
  ),
  constraint placement_interview_panelists_name_len_check check (char_length(full_name) <= 120),
  constraint placement_interview_panelists_designation_len_check check (
    designation is null or char_length(designation) <= 120
  ),
  constraint placement_interview_panelists_org_len_check check (
    organization is null or char_length(organization) <= 160
  ),
  constraint placement_interview_panelists_email_len_check check (
    email is null or char_length(email) <= 160
  ),
  constraint placement_interview_panelists_phone_len_check check (
    phone is null or char_length(phone) <= 32
  ),
  constraint placement_interview_panelists_sort_positive check (sort_order >= 1)
);

create unique index placement_interview_panelists_session_name_type_uidx
  on public.placement_interview_panelists (session_id, lower(btrim(full_name)), interviewer_type);
create index placement_interview_panelists_institution_session_idx
  on public.placement_interview_panelists (institution_id, session_id);

comment on table public.placement_interview_panelists is
  'Session-scoped interviewers. Not a reusable interviewer CRM. Students have no SELECT.';

create table public.placement_interview_appointments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  session_id uuid not null references public.placement_interview_sessions (id) on delete restrict,
  candidate_id uuid not null,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  scheduled_start_at timestamptz not null,
  scheduled_end_at timestamptz not null,
  sequence_no integer,
  status text not null default 'SCHEDULED',
  operational_notes text,
  superseded_by_appointment_id uuid references public.placement_interview_appointments (id) on delete restrict,
  supersede_reason text,
  overall_rating integer,
  technical_rating integer,
  communication_rating integer,
  problem_solving_rating integer,
  domain_rating integer,
  strengths text,
  concerns text,
  comments text,
  recommendation text not null default 'NONE',
  attendance_correction_reason text,
  feedback_correction_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_interview_appointments_session_institution_fkey
    foreign key (session_id, institution_id)
    references public.placement_interview_sessions (id, institution_id)
    on delete restrict,
  constraint placement_interview_appointments_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_interview_appointments_stage_institution_fkey
    foreign key (stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_interview_appointments_candidate_consistency_fkey
    foreign key (candidate_id, stage_id, student_id, institution_id)
    references public.placement_selection_candidates (id, stage_id, student_id, institution_id)
    on delete restrict,
  constraint placement_interview_appointments_status_check check (
    status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'SUPERSEDED')
  ),
  constraint placement_interview_appointments_recommendation_check check (
    recommendation in ('NONE', 'RECOMMEND_PROGRESS', 'RECOMMEND_NOT_PROGRESS', 'HOLD')
  ),
  constraint placement_interview_appointments_window_check check (
    scheduled_end_at > scheduled_start_at
  ),
  constraint placement_interview_appointments_rating_check check (
    (overall_rating is null or overall_rating between 1 and 5)
    and (technical_rating is null or technical_rating between 1 and 5)
    and (communication_rating is null or communication_rating between 1 and 5)
    and (problem_solving_rating is null or problem_solving_rating between 1 and 5)
    and (domain_rating is null or domain_rating between 1 and 5)
  ),
  constraint placement_interview_appointments_notes_len_check check (
    operational_notes is null or char_length(operational_notes) <= 2000
  ),
  constraint placement_interview_appointments_text_len_check check (
    (strengths is null or char_length(strengths) <= 2000)
    and (concerns is null or char_length(concerns) <= 2000)
    and (comments is null or char_length(comments) <= 4000)
    and (supersede_reason is null or char_length(supersede_reason) <= 500)
    and (attendance_correction_reason is null or char_length(attendance_correction_reason) <= 500)
    and (feedback_correction_reason is null or char_length(feedback_correction_reason) <= 500)
  )
);

create unique index placement_interview_appointments_active_stage_student_uidx
  on public.placement_interview_appointments (stage_id, student_id)
  where status = 'SCHEDULED';
create index placement_interview_appointments_institution_session_idx
  on public.placement_interview_appointments (institution_id, session_id, status);
create index placement_interview_appointments_institution_student_idx
  on public.placement_interview_appointments (institution_id, student_id, status);
create index placement_interview_appointments_institution_stage_idx
  on public.placement_interview_appointments (institution_id, stage_id);

comment on table public.placement_interview_appointments is
  'P8 sitting for a P7 stage candidate. One active SCHEDULED row per stage+student. Feedback is panel-consolidated.';

create trigger placement_interview_appointments_set_updated_at
before update on public.placement_interview_appointments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------------

revoke all on table public.placement_interview_sessions from public, anon, authenticated;
revoke all on table public.placement_interview_panelists from public, anon, authenticated;
revoke all on table public.placement_interview_appointments from public, anon, authenticated;

grant select on table public.placement_interview_sessions to authenticated;
grant select on table public.placement_interview_panelists to authenticated;
grant select on table public.placement_interview_appointments to authenticated;

alter table public.placement_interview_sessions enable row level security;
alter table public.placement_interview_sessions force row level security;
alter table public.placement_interview_panelists enable row level security;
alter table public.placement_interview_panelists force row level security;
alter table public.placement_interview_appointments enable row level security;
alter table public.placement_interview_appointments force row level security;

create policy placement_interview_sessions_select_operator
  on public.placement_interview_sessions
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_interview_sessions_select_own_student
  on public.placement_interview_sessions
  for select
  to authenticated
  using (
    public.is_student()
    and institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.placement_interview_appointments a
      join public.student_profiles sp on sp.id = a.student_id
      where a.session_id = placement_interview_sessions.id
        and a.institution_id = placement_interview_sessions.institution_id
        and sp.user_id = auth.uid()
        and sp.institution_id = placement_interview_sessions.institution_id
        and a.status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED')
    )
  );

create policy placement_interview_panelists_select_operator
  on public.placement_interview_panelists
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_interview_appointments_select_operator
  on public.placement_interview_appointments
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

-- Students have no SELECT policy on appointments or panelists.
-- Own schedule is exposed only via list_own_placement_interview_schedule()
-- which omits feedback, recommendation, operational notes, and contacts.

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------

create or replace function public.placement_interview_write_required_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    'SUPER_ADMIN',
    p_action,
    'PLACEMENT_INTERVIEW',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_interview_rpc')
  );
end;
$$;

revoke all on function public.placement_interview_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared guards
-- ---------------------------------------------------------------------------

create or replace function public.placement_interview_require_operator()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_INTERVIEW_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_INTERVIEW_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_INTERVIEW_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  return v_inst;
end;
$$;

revoke all on function public.placement_interview_require_operator() from public, anon, authenticated;

create or replace function public.placement_interview_lock_writable_stage(p_stage_id uuid)
returns public.placement_selection_stages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_stage public.placement_selection_stages%rowtype;
  v_drive public.placement_drives%rowtype;
begin
  v_inst := public.placement_interview_require_operator();
  if p_stage_id is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  select * into v_stage
  from public.placement_selection_stages s
  where s.id = p_stage_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_stage.status not in ('OPEN', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_INTERVIEW_STAGE_FROZEN';
  end if;
  select * into v_drive
  from public.placement_drives d
  where d.id = v_stage.drive_id
    and d.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_drive.status in ('CANCELLED', 'COMPLETED') then
    raise exception 'PLACEMENT_INTERVIEW_DRIVE_FROZEN';
  end if;
  return v_stage;
end;
$$;

revoke all on function public.placement_interview_lock_writable_stage(uuid)
  from public, anon, authenticated;

create or replace function public.placement_interview_assert_mode_ready(
  p_mode text,
  p_venue text,
  p_meeting_url text,
  p_joining_instructions text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_mode = 'IN_PERSON' and nullif(btrim(coalesce(p_venue, '')), '') is null then
    raise exception 'PLACEMENT_INTERVIEW_MODE_INCOMPLETE';
  end if;
  if p_mode = 'ONLINE' and nullif(btrim(coalesce(p_meeting_url, '')), '') is null then
    raise exception 'PLACEMENT_INTERVIEW_MODE_INCOMPLETE';
  end if;
  if p_mode = 'PHONE' and nullif(btrim(coalesce(p_joining_instructions, '')), '') is null then
    raise exception 'PLACEMENT_INTERVIEW_MODE_INCOMPLETE';
  end if;
end;
$$;

revoke all on function public.placement_interview_assert_mode_ready(text, text, text, text)
  from public, anon, authenticated;

create or replace function public.placement_interview_assert_candidate_schedulable(
  p_stage_id uuid,
  p_student_id uuid,
  p_institution_id uuid
)
returns public.placement_selection_candidates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate public.placement_selection_candidates%rowtype;
  v_decision text;
begin
  select * into v_candidate
  from public.placement_selection_candidates c
  where c.stage_id = p_stage_id
    and c.student_id = p_student_id
    and c.institution_id = p_institution_id
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_CANDIDATE_NOT_FOUND';
  end if;

  select d.decision into v_decision
  from public.placement_selection_decisions d
  where d.stage_id = p_stage_id
    and d.student_id = p_student_id
    and d.institution_id = p_institution_id;

  if v_decision in ('NOT_PROGRESSED', 'WITHDRAWN', 'PROGRESSED', 'ABSENT') then
    raise exception 'PLACEMENT_INTERVIEW_CANDIDATE_BLOCKED';
  end if;

  return v_candidate;
end;
$$;

revoke all on function public.placement_interview_assert_candidate_schedulable(uuid, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.placement_interview_assert_no_overlap(
  p_institution_id uuid,
  p_student_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_exclude_appointment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.placement_interview_appointments a
    where a.institution_id = p_institution_id
      and a.student_id = p_student_id
      and a.status = 'SCHEDULED'
      and (p_exclude_appointment_id is null or a.id <> p_exclude_appointment_id)
      and tstzrange(a.scheduled_start_at, a.scheduled_end_at, '[)')
        && tstzrange(p_start, p_end, '[)')
  ) then
    raise exception 'PLACEMENT_INTERVIEW_OVERLAP';
  end if;
end;
$$;

revoke all on function public.placement_interview_assert_no_overlap(uuid, uuid, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Session RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_placement_interview_session(
  p_stage_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_mode text,
  p_venue text default null,
  p_meeting_url text default null,
  p_joining_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stage public.placement_selection_stages%rowtype;
  v_row public.placement_interview_sessions%rowtype;
begin
  v_stage := public.placement_interview_lock_writable_stage(p_stage_id);
  if p_starts_at is null or p_ends_at is null or p_mode is null or p_ends_at <= p_starts_at then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  begin
    insert into public.placement_interview_sessions (
      institution_id, drive_id, stage_id, title, starts_at, ends_at, mode,
      venue, meeting_url, joining_instructions, status, created_by, updated_by
    ) values (
      v_stage.institution_id, v_stage.drive_id, v_stage.id,
      nullif(btrim(coalesce(p_title, '')), ''),
      p_starts_at, p_ends_at, p_mode,
      nullif(btrim(coalesce(p_venue, '')), ''),
      nullif(btrim(coalesce(p_meeting_url, '')), ''),
      nullif(btrim(coalesce(p_joining_instructions, '')), ''),
      'DRAFT', auth.uid(), auth.uid()
    )
    returning * into v_row;
  exception
    when check_violation then
      raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_SESSION_CREATED',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.update_placement_interview_session_draft(
  p_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_mode text,
  p_venue text default null,
  p_meeting_url text default null,
  p_joining_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_sessions%rowtype;
  v_row public.placement_interview_sessions%rowtype;
  v_stage public.placement_selection_stages%rowtype;
begin
  v_inst := public.placement_interview_require_operator();
  select * into v_before
  from public.placement_interview_sessions s
  where s.id = p_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  v_stage := public.placement_interview_lock_writable_stage(v_before.stage_id);
  if p_starts_at is null or p_ends_at is null or p_mode is null or p_ends_at <= p_starts_at then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  update public.placement_interview_sessions
  set
    title = nullif(btrim(coalesce(p_title, '')), ''),
    starts_at = p_starts_at,
    ends_at = p_ends_at,
    mode = p_mode,
    venue = nullif(btrim(coalesce(p_venue, '')), ''),
    meeting_url = nullif(btrim(coalesce(p_meeting_url, '')), ''),
    joining_instructions = nullif(btrim(coalesce(p_joining_instructions, '')), ''),
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_SESSION_UPDATED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.transition_placement_interview_session(
  p_id uuid,
  p_expected_status text,
  p_next_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_sessions%rowtype;
  v_row public.placement_interview_sessions%rowtype;
  v_action text;
begin
  v_inst := public.placement_interview_require_operator();
  if p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  select * into v_before
  from public.placement_interview_sessions s
  where s.id = p_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status <> p_expected_status then
    raise exception 'PLACEMENT_INTERVIEW_CONFLICT';
  end if;

  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  if p_next_status = 'SCHEDULED' then
    if p_expected_status <> 'DRAFT' then
      raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
    end if;
    perform public.placement_interview_assert_mode_ready(
      v_before.mode, v_before.venue, v_before.meeting_url, v_before.joining_instructions
    );
  elsif p_next_status = 'CANCELLED' then
    if p_expected_status not in ('DRAFT', 'SCHEDULED') then
      raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
    end if;
    if nullif(btrim(coalesce(p_reason, '')), '') is null then
      raise exception 'PLACEMENT_INTERVIEW_REASON_REQUIRED';
    end if;
  else
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;

  update public.placement_interview_sessions
  set
    status = p_next_status,
    cancellation_reason = case
      when p_next_status = 'CANCELLED' then nullif(btrim(coalesce(p_reason, '')), '')
      else cancellation_reason
    end,
    cancelled_at = case when p_next_status = 'CANCELLED' then now() else cancelled_at end,
    cancelled_by = case when p_next_status = 'CANCELLED' then auth.uid() else cancelled_by end,
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  if p_next_status = 'CANCELLED' then
    update public.placement_interview_appointments
    set
      status = 'CANCELLED',
      updated_by = auth.uid()
    where session_id = p_id
      and institution_id = v_inst
      and status = 'SCHEDULED';
  end if;

  v_action := case p_next_status
    when 'SCHEDULED' then 'PLACEMENT_INTERVIEW_SESSION_SCHEDULED'
    when 'CANCELLED' then 'PLACEMENT_INTERVIEW_SESSION_CANCELLED'
    else 'PLACEMENT_INTERVIEW_SESSION_UPDATED'
  end;

  perform public.placement_interview_write_required_audit(
    v_action,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    p_reason
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.delete_placement_interview_session_draft(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_sessions%rowtype;
begin
  v_inst := public.placement_interview_require_operator();
  select * into v_before
  from public.placement_interview_sessions s
  where s.id = p_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  if exists (
    select 1 from public.placement_interview_appointments a
    where a.session_id = p_id and a.institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;

  delete from public.placement_interview_panelists
  where session_id = p_id and institution_id = v_inst;
  delete from public.placement_interview_sessions
  where id = p_id and institution_id = v_inst;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_SESSION_DRAFT_DELETED',
    p_id,
    to_jsonb(v_before),
    null,
    null
  );
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Panelist RPCs
-- ---------------------------------------------------------------------------

create or replace function public.upsert_placement_interview_panelist(
  p_session_id uuid,
  p_full_name text,
  p_interviewer_type text,
  p_designation text default null,
  p_organization text default null,
  p_email text default null,
  p_phone text default null,
  p_sort_order integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_session public.placement_interview_sessions%rowtype;
  v_row public.placement_interview_panelists%rowtype;
  v_name text;
begin
  v_inst := public.placement_interview_require_operator();
  v_name := nullif(btrim(coalesce(p_full_name, '')), '');
  if p_session_id is null or v_name is null or p_interviewer_type is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  select * into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_session.status = 'CANCELLED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_session.stage_id);

  begin
    insert into public.placement_interview_panelists (
      institution_id, drive_id, stage_id, session_id, full_name, designation,
      organization, interviewer_type, email, phone, sort_order, created_by
    ) values (
      v_inst, v_session.drive_id, v_session.stage_id, v_session.id, v_name,
      nullif(btrim(coalesce(p_designation, '')), ''),
      nullif(btrim(coalesce(p_organization, '')), ''),
      p_interviewer_type,
      nullif(btrim(coalesce(p_email, '')), ''),
      nullif(btrim(coalesce(p_phone, '')), ''),
      coalesce(p_sort_order, 1),
      auth.uid()
    )
    returning * into v_row;
  exception
    when unique_violation then
      raise exception 'PLACEMENT_INTERVIEW_CONFLICT';
    when check_violation then
      raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_PANELIST_UPSERTED',
    v_row.id,
    null,
    to_jsonb(v_row) - 'email' - 'phone',
    null
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.delete_placement_interview_panelist(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_panelists%rowtype;
  v_session public.placement_interview_sessions%rowtype;
begin
  v_inst := public.placement_interview_require_operator();
  select * into v_before
  from public.placement_interview_panelists p
  where p.id = p_id
    and p.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  select * into v_session
  from public.placement_interview_sessions s
  where s.id = v_before.session_id
    and s.institution_id = v_inst;
  if exists (
    select 1 from public.placement_interview_appointments a
    where a.session_id = v_before.session_id
      and a.institution_id = v_inst
      and a.status = 'COMPLETED'
  ) then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  delete from public.placement_interview_panelists
  where id = p_id and institution_id = v_inst;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_PANELIST_DELETED',
    p_id,
    to_jsonb(v_before) - 'email' - 'phone',
    null,
    null
  );
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Appointment RPCs
-- ---------------------------------------------------------------------------

create or replace function public.schedule_placement_interview_appointment(
  p_session_id uuid,
  p_student_id uuid,
  p_scheduled_start_at timestamptz default null,
  p_scheduled_end_at timestamptz default null,
  p_sequence_no integer default null,
  p_operational_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_session public.placement_interview_sessions%rowtype;
  v_candidate public.placement_selection_candidates%rowtype;
  v_row public.placement_interview_appointments%rowtype;
  v_start timestamptz;
  v_end timestamptz;
begin
  v_inst := public.placement_interview_require_operator();
  select * into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_session.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_session.stage_id);

  v_candidate := public.placement_interview_assert_candidate_schedulable(
    v_session.stage_id, p_student_id, v_inst
  );

  v_start := coalesce(p_scheduled_start_at, v_session.starts_at);
  v_end := coalesce(p_scheduled_end_at, v_session.ends_at);
  if v_end <= v_start or v_start < v_session.starts_at or v_end > v_session.ends_at then
    raise exception 'PLACEMENT_INTERVIEW_WINDOW';
  end if;
  perform public.placement_interview_assert_no_overlap(v_inst, p_student_id, v_start, v_end, null);

  begin
    insert into public.placement_interview_appointments (
      institution_id, drive_id, stage_id, session_id, candidate_id, student_id,
      scheduled_start_at, scheduled_end_at, sequence_no, status, operational_notes,
      created_by, updated_by
    ) values (
      v_inst, v_session.drive_id, v_session.stage_id, v_session.id,
      v_candidate.id, v_candidate.student_id, v_start, v_end, p_sequence_no,
      'SCHEDULED', nullif(btrim(coalesce(p_operational_notes, '')), ''),
      auth.uid(), auth.uid()
    )
    returning * into v_row;
  exception
    when unique_violation then
      raise exception 'PLACEMENT_INTERVIEW_DUPLICATE_ACTIVE';
    when foreign_key_violation then
      raise exception 'PLACEMENT_INTERVIEW_CANDIDATE_NOT_FOUND';
  end;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_APPOINTMENT_SCHEDULED',
    v_row.id,
    null,
    to_jsonb(v_row) - 'overall_rating' - 'technical_rating' - 'communication_rating'
      - 'problem_solving_rating' - 'domain_rating' - 'strengths' - 'concerns'
      - 'comments' - 'recommendation' - 'operational_notes',
    null
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.bulk_schedule_placement_interview_appointments(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_session public.placement_interview_sessions%rowtype;
  v_generated integer := 0;
  v_candidate record;
begin
  v_inst := public.placement_interview_require_operator();
  select * into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_session.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_session.stage_id);

  for v_candidate in
    select c.*
    from public.placement_selection_candidates c
    left join public.placement_selection_decisions d
      on d.stage_id = c.stage_id
     and d.student_id = c.student_id
     and d.institution_id = c.institution_id
    where c.stage_id = v_session.stage_id
      and c.institution_id = v_inst
      and (d.decision is null or d.decision in ('PENDING', 'ON_HOLD'))
      and not exists (
        select 1 from public.placement_interview_appointments a
        where a.stage_id = c.stage_id
          and a.student_id = c.student_id
          and a.status = 'SCHEDULED'
      )
  loop
    begin
      perform public.placement_interview_assert_no_overlap(
        v_inst, v_candidate.student_id, v_session.starts_at, v_session.ends_at, null
      );
      insert into public.placement_interview_appointments (
        institution_id, drive_id, stage_id, session_id, candidate_id, student_id,
        scheduled_start_at, scheduled_end_at, status, created_by, updated_by
      ) values (
        v_inst, v_session.drive_id, v_session.stage_id, v_session.id,
        v_candidate.id, v_candidate.student_id, v_session.starts_at, v_session.ends_at,
        'SCHEDULED', auth.uid(), auth.uid()
      );
      v_generated := v_generated + 1;
    exception
      when unique_violation then
        null;
      when others then
        if sqlerrm like '%PLACEMENT_INTERVIEW_OVERLAP%' then
          null;
        else
          raise;
        end if;
    end;
  end loop;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_APPOINTMENT_BULK_SCHEDULED',
    v_session.id,
    null,
    jsonb_build_object('session_id', v_session.id, 'generated', v_generated),
    null
  );
  return jsonb_build_object('session_id', v_session.id, 'generated', v_generated);
end;
$$;

create or replace function public.reschedule_placement_interview_appointment(
  p_appointment_id uuid,
  p_session_id uuid,
  p_reason text,
  p_scheduled_start_at timestamptz default null,
  p_scheduled_end_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_old public.placement_interview_appointments%rowtype;
  v_session public.placement_interview_sessions%rowtype;
  v_new public.placement_interview_appointments%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_reason text;
begin
  v_inst := public.placement_interview_require_operator();
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'PLACEMENT_INTERVIEW_REASON_REQUIRED';
  end if;

  select * into v_old
  from public.placement_interview_appointments a
  where a.id = p_appointment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_old.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;

  select * into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_session.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  if v_session.stage_id <> v_old.stage_id then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_session.stage_id);
  perform public.placement_interview_assert_candidate_schedulable(
    v_old.stage_id, v_old.student_id, v_inst
  );

  v_start := coalesce(p_scheduled_start_at, v_session.starts_at);
  v_end := coalesce(p_scheduled_end_at, v_session.ends_at);
  if v_end <= v_start or v_start < v_session.starts_at or v_end > v_session.ends_at then
    raise exception 'PLACEMENT_INTERVIEW_WINDOW';
  end if;
  perform public.placement_interview_assert_no_overlap(
    v_inst, v_old.student_id, v_start, v_end, v_old.id
  );

  -- Release the one-active-SCHEDULED unique index before inserting the replacement.
  update public.placement_interview_appointments
  set
    status = 'SUPERSEDED',
    supersede_reason = v_reason,
    updated_by = auth.uid()
  where id = v_old.id
    and institution_id = v_inst;

  insert into public.placement_interview_appointments (
    institution_id, drive_id, stage_id, session_id, candidate_id, student_id,
    scheduled_start_at, scheduled_end_at, sequence_no, status, created_by, updated_by
  ) values (
    v_inst, v_session.drive_id, v_session.stage_id, v_session.id,
    v_old.candidate_id, v_old.student_id, v_start, v_end, v_old.sequence_no,
    'SCHEDULED', auth.uid(), auth.uid()
  )
  returning * into v_new;

  update public.placement_interview_appointments
  set
    superseded_by_appointment_id = v_new.id,
    updated_by = auth.uid()
  where id = v_old.id
    and institution_id = v_inst;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_APPOINTMENT_RESCHEDULED',
    v_new.id,
    to_jsonb(v_old),
    to_jsonb(v_new),
    v_reason
  );
  return to_jsonb(v_new);
end;
$$;

create or replace function public.cancel_placement_interview_appointment(
  p_appointment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_appointments%rowtype;
  v_row public.placement_interview_appointments%rowtype;
  v_reason text;
begin
  v_inst := public.placement_interview_require_operator();
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'PLACEMENT_INTERVIEW_REASON_REQUIRED';
  end if;

  select * into v_before
  from public.placement_interview_appointments a
  where a.id = p_appointment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  update public.placement_interview_appointments
  set
    status = 'CANCELLED',
    operational_notes = coalesce(operational_notes || E'\n', '') || v_reason,
    updated_by = auth.uid()
  where id = p_appointment_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_APPOINTMENT_CANCELLED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.mark_placement_interview_attendance(
  p_appointment_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_appointments%rowtype;
  v_row public.placement_interview_appointments%rowtype;
begin
  v_inst := public.placement_interview_require_operator();
  if p_status not in ('COMPLETED', 'NO_SHOW') then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  select * into v_before
  from public.placement_interview_appointments a
  where a.id = p_appointment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status <> 'SCHEDULED' then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  update public.placement_interview_appointments
  set status = p_status, updated_by = auth.uid()
  where id = p_appointment_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_ATTENDANCE_MARKED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.correct_placement_interview_attendance(
  p_appointment_id uuid,
  p_status text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_appointments%rowtype;
  v_row public.placement_interview_appointments%rowtype;
  v_reason text;
begin
  v_inst := public.placement_interview_require_operator();
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'PLACEMENT_INTERVIEW_REASON_REQUIRED';
  end if;
  if p_status not in ('COMPLETED', 'NO_SHOW') then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  select * into v_before
  from public.placement_interview_appointments a
  where a.id = p_appointment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status not in ('COMPLETED', 'NO_SHOW') then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  update public.placement_interview_appointments
  set
    status = p_status,
    attendance_correction_reason = v_reason,
    updated_by = auth.uid()
  where id = p_appointment_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_ATTENDANCE_CORRECTED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );
  return to_jsonb(v_row);
end;
$$;

create or replace function public.upsert_placement_interview_feedback(
  p_appointment_id uuid,
  p_overall_rating integer default null,
  p_technical_rating integer default null,
  p_communication_rating integer default null,
  p_problem_solving_rating integer default null,
  p_domain_rating integer default null,
  p_strengths text default null,
  p_concerns text default null,
  p_comments text default null,
  p_recommendation text default 'NONE',
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_interview_appointments%rowtype;
  v_row public.placement_interview_appointments%rowtype;
  v_recommendation text;
  v_reason text;
  v_had_feedback boolean;
begin
  v_inst := public.placement_interview_require_operator();
  v_recommendation := coalesce(nullif(btrim(coalesce(p_recommendation, '')), ''), 'NONE');
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');

  select * into v_before
  from public.placement_interview_appointments a
  where a.id = p_appointment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;
  if v_before.status not in ('COMPLETED', 'NO_SHOW', 'SCHEDULED') then
    raise exception 'PLACEMENT_INTERVIEW_INVALID_TRANSITION';
  end if;
  if v_recommendation in ('RECOMMEND_PROGRESS', 'RECOMMEND_NOT_PROGRESS')
     and v_before.status <> 'COMPLETED' then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;
  perform public.placement_interview_lock_writable_stage(v_before.stage_id);

  v_had_feedback :=
    v_before.overall_rating is not null
    or v_before.technical_rating is not null
    or v_before.communication_rating is not null
    or v_before.problem_solving_rating is not null
    or v_before.domain_rating is not null
    or v_before.strengths is not null
    or v_before.concerns is not null
    or v_before.comments is not null
    or v_before.recommendation <> 'NONE';

  if v_had_feedback and v_reason is null then
    raise exception 'PLACEMENT_INTERVIEW_REASON_REQUIRED';
  end if;

  update public.placement_interview_appointments
  set
    overall_rating = p_overall_rating,
    technical_rating = p_technical_rating,
    communication_rating = p_communication_rating,
    problem_solving_rating = p_problem_solving_rating,
    domain_rating = p_domain_rating,
    strengths = nullif(btrim(coalesce(p_strengths, '')), ''),
    concerns = nullif(btrim(coalesce(p_concerns, '')), ''),
    comments = nullif(btrim(coalesce(p_comments, '')), ''),
    recommendation = v_recommendation,
    feedback_correction_reason = case when v_had_feedback then v_reason else feedback_correction_reason end,
    updated_by = auth.uid()
  where id = p_appointment_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_interview_write_required_audit(
    'PLACEMENT_INTERVIEW_FEEDBACK_UPSERTED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );
  return to_jsonb(v_row);
end;
$$;

-- Student-safe schedule projection. No feedback, recommendation, notes, or panel contacts.
create or replace function public.list_own_placement_interview_schedule()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid;
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_INTERVIEW_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_INTERVIEW_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst;
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x))
    from (
      select
        a.id,
        a.drive_id,
        a.stage_id,
        a.session_id,
        a.scheduled_start_at,
        a.scheduled_end_at,
        a.status,
        s.mode,
        s.venue,
        s.meeting_url,
        s.joining_instructions,
        s.title as session_title,
        st.display_name as stage_display_name,
        st.stage_type
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_stages st
        on st.id = a.stage_id
       and st.institution_id = a.institution_id
      where a.student_id = v_student
        and a.institution_id = v_inst
        and a.status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED')
        and s.status in ('SCHEDULED', 'CANCELLED')
      order by a.scheduled_start_at
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Execute grants
-- ---------------------------------------------------------------------------

revoke all on function public.create_placement_interview_session(uuid, text, timestamptz, timestamptz, text, text, text, text)
  from public, anon;
grant execute on function public.create_placement_interview_session(uuid, text, timestamptz, timestamptz, text, text, text, text)
  to authenticated;

revoke all on function public.update_placement_interview_session_draft(uuid, text, timestamptz, timestamptz, text, text, text, text)
  from public, anon;
grant execute on function public.update_placement_interview_session_draft(uuid, text, timestamptz, timestamptz, text, text, text, text)
  to authenticated;

revoke all on function public.transition_placement_interview_session(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_placement_interview_session(uuid, text, text, text)
  to authenticated;

revoke all on function public.delete_placement_interview_session_draft(uuid)
  from public, anon;
grant execute on function public.delete_placement_interview_session_draft(uuid)
  to authenticated;

revoke all on function public.upsert_placement_interview_panelist(uuid, text, text, text, text, text, text, integer)
  from public, anon;
grant execute on function public.upsert_placement_interview_panelist(uuid, text, text, text, text, text, text, integer)
  to authenticated;

revoke all on function public.delete_placement_interview_panelist(uuid)
  from public, anon;
grant execute on function public.delete_placement_interview_panelist(uuid)
  to authenticated;

revoke all on function public.schedule_placement_interview_appointment(uuid, uuid, timestamptz, timestamptz, integer, text)
  from public, anon;
grant execute on function public.schedule_placement_interview_appointment(uuid, uuid, timestamptz, timestamptz, integer, text)
  to authenticated;

revoke all on function public.bulk_schedule_placement_interview_appointments(uuid)
  from public, anon;
grant execute on function public.bulk_schedule_placement_interview_appointments(uuid)
  to authenticated;

revoke all on function public.reschedule_placement_interview_appointment(uuid, uuid, text, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.reschedule_placement_interview_appointment(uuid, uuid, text, timestamptz, timestamptz)
  to authenticated;

revoke all on function public.cancel_placement_interview_appointment(uuid, text)
  from public, anon;
grant execute on function public.cancel_placement_interview_appointment(uuid, text)
  to authenticated;

revoke all on function public.mark_placement_interview_attendance(uuid, text)
  from public, anon;
grant execute on function public.mark_placement_interview_attendance(uuid, text)
  to authenticated;

revoke all on function public.correct_placement_interview_attendance(uuid, text, text)
  from public, anon;
grant execute on function public.correct_placement_interview_attendance(uuid, text, text)
  to authenticated;

revoke all on function public.upsert_placement_interview_feedback(uuid, integer, integer, integer, integer, integer, text, text, text, text, text)
  from public, anon;
grant execute on function public.upsert_placement_interview_feedback(uuid, integer, integer, integer, integer, integer, text, text, text, text, text)
  to authenticated;

revoke all on function public.list_own_placement_interview_schedule()
  from public, anon;
grant execute on function public.list_own_placement_interview_schedule()
  to authenticated;

-- PGRST embed hints. Simple + composite FKs to the same parent are required for
-- institution consistency, so unhinted embeds of stages/drives/sessions are ambiguous.
-- Services MUST use:
--   placement_selection_stages!placement_interview_sessions_stage_id_fkey
--   placement_drives!placement_interview_sessions_drive_id_fkey
--   placement_interview_sessions!placement_interview_appointments_session_id_fkey
--   student_profiles!placement_interview_appointments_student_id_fkey
--   placement_selection_candidates!placement_interview_appointments_candidate_consistency_fkey
-- Do not add a second student_profiles FK on appointments.
