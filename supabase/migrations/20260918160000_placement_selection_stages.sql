-- ISSM College OS
-- Placement Phase 7: Shortlisting & Configurable Selection Stage Tracking
-- Additive only. Does not invent Placement Head or Placement Officer database roles.
-- Does not implement Phase 8 Interview Management, Final Selection, Offers, or Joining.
-- Mutations via SECURITY DEFINER RPCs only. Final RESULTS_PUBLISHED requires is_placements_admin().
-- Assessment qualification (Phase 6) is an optional candidate source; it does not auto-shortlist.

create unique index if not exists placement_drives_id_institution_uidx
  on public.placement_drives (id, institution_id);

create table public.placement_selection_stages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  stage_type text not null,
  display_name text not null,
  sequence_no integer not null,
  scheduled_at timestamptz,
  stage_mode text,
  venue text,
  instructions text,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_selection_stages_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_selection_stages_display_name_not_blank check (
    length(btrim(display_name)) > 0
  ),
  constraint placement_selection_stages_type_check check (
    stage_type in (
      'SHORTLIST',
      'GROUP_DISCUSSION',
      'TECHNICAL_ROUND',
      'HR_ROUND',
      'MANAGERIAL_ROUND',
      'CASE_DISCUSSION',
      'PRESENTATION',
      'OTHER'
    )
  ),
  constraint placement_selection_stages_mode_check check (
    stage_mode is null or stage_mode in ('ONLINE', 'OFFLINE', 'HYBRID')
  ),
  constraint placement_selection_stages_status_check check (
    status in (
      'DRAFT',
      'OPEN',
      'RESULTS_DRAFT',
      'RESULTS_PUBLISHED',
      'CLOSED',
      'CANCELLED'
    )
  ),
  constraint placement_selection_stages_sequence_positive check (sequence_no >= 1),
  constraint placement_selection_stages_venue_len_check check (
    venue is null or char_length(venue) <= 240
  ),
  constraint placement_selection_stages_instructions_len_check check (
    instructions is null or char_length(instructions) <= 4000
  )
);

create unique index placement_selection_stages_id_institution_uidx
  on public.placement_selection_stages (id, institution_id);
create unique index placement_selection_stages_drive_sequence_uidx
  on public.placement_selection_stages (drive_id, sequence_no);
create index placement_selection_stages_institution_drive_idx
  on public.placement_selection_stages (institution_id, drive_id, sequence_no);
create index placement_selection_stages_institution_status_idx
  on public.placement_selection_stages (institution_id, status);

comment on table public.placement_selection_stages is
  'Configurable per-drive selection pipeline stages. Optional. Mutations use Phase 7 RPCs only.';

create trigger placement_selection_stages_set_updated_at
before update on public.placement_selection_stages
for each row execute function public.set_updated_at();

create table public.placement_selection_candidates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  source text not null,
  source_ref_id uuid,
  gd_group_code text,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_selection_candidates_stage_institution_fkey
    foreign key (stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_selection_candidates_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_selection_candidates_source_check check (
    source in (
      'REGISTERED',
      'PRESENT',
      'ASSESSMENT_QUALIFIED',
      'PREVIOUS_STAGE',
      'COMPANY_SHORTLIST'
    )
  ),
  constraint placement_selection_candidates_gd_group_len_check check (
    gd_group_code is null or (char_length(btrim(gd_group_code)) > 0 and char_length(gd_group_code) <= 40)
  )
);

create unique index placement_selection_candidates_stage_student_uidx
  on public.placement_selection_candidates (stage_id, student_id);
create unique index placement_selection_candidates_id_stage_student_institution_uidx
  on public.placement_selection_candidates (id, stage_id, student_id, institution_id);
create index placement_selection_candidates_institution_stage_idx
  on public.placement_selection_candidates (institution_id, stage_id);
create index placement_selection_candidates_institution_student_idx
  on public.placement_selection_candidates (institution_id, student_id);

comment on table public.placement_selection_candidates is
  'Candidate pool for a selection stage. Canonical student identity is public.student_profiles.id.';

create table public.placement_selection_decisions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  candidate_id uuid not null,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  decision text not null default 'PENDING',
  remarks text,
  entered_by uuid references public.users (id) on delete restrict,
  entered_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  updated_at timestamptz not null default now(),
  correction_reason text,
  constraint placement_selection_decisions_stage_institution_fkey
    foreign key (stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_selection_decisions_candidate_consistency_fkey
    foreign key (candidate_id, stage_id, student_id, institution_id)
    references public.placement_selection_candidates (id, stage_id, student_id, institution_id)
    on delete restrict,
  constraint placement_selection_decisions_decision_check check (
    decision in (
      'PENDING',
      'PROGRESSED',
      'NOT_PROGRESSED',
      'ON_HOLD',
      'ABSENT',
      'WITHDRAWN'
    )
  ),
  constraint placement_selection_decisions_remarks_len_check check (
    remarks is null or char_length(remarks) <= 1000
  ),
  constraint placement_selection_decisions_correction_reason_len_check check (
    correction_reason is null or char_length(correction_reason) <= 500
  )
);

create unique index placement_selection_decisions_stage_student_uidx
  on public.placement_selection_decisions (stage_id, student_id);
create index placement_selection_decisions_institution_stage_idx
  on public.placement_selection_decisions (institution_id, stage_id);

comment on table public.placement_selection_decisions is
  'Stage decisions for selection candidates. Student-visible only after RESULTS_PUBLISHED.';

create trigger placement_selection_decisions_set_updated_at
before update on public.placement_selection_decisions
for each row execute function public.set_updated_at();

revoke all on table public.placement_selection_stages from public, anon, authenticated;
revoke all on table public.placement_selection_candidates from public, anon, authenticated;
revoke all on table public.placement_selection_decisions from public, anon, authenticated;

grant select on table public.placement_selection_stages to authenticated;
grant select on table public.placement_selection_candidates to authenticated;
grant select on table public.placement_selection_decisions to authenticated;

alter table public.placement_selection_stages enable row level security;
alter table public.placement_selection_stages force row level security;
alter table public.placement_selection_candidates enable row level security;
alter table public.placement_selection_candidates force row level security;
alter table public.placement_selection_decisions enable row level security;
alter table public.placement_selection_decisions force row level security;

create policy placement_selection_stages_select_operator
  on public.placement_selection_stages
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_selection_stages_select_own_student
  on public.placement_selection_stages
  for select
  to authenticated
  using (
    public.current_app_user_has_role('STUDENT')
    and institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.placement_selection_candidates c
      join public.student_profiles sp on sp.id = c.student_id
      where c.stage_id = placement_selection_stages.id
        and c.institution_id = placement_selection_stages.institution_id
        and sp.user_id = auth.uid()
        and sp.institution_id = placement_selection_stages.institution_id
    )
  );

create policy placement_selection_candidates_select_operator
  on public.placement_selection_candidates
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_selection_candidates_select_own_student
  on public.placement_selection_candidates
  for select
  to authenticated
  using (
    public.current_app_user_has_role('STUDENT')
    and institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.student_profiles sp
      where sp.id = placement_selection_candidates.student_id
        and sp.user_id = auth.uid()
        and sp.institution_id = placement_selection_candidates.institution_id
    )
  );

create policy placement_selection_decisions_select_operator
  on public.placement_selection_decisions
  for select
  to authenticated
  using (
    public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_selection_decisions_select_own_published_student
  on public.placement_selection_decisions
  for select
  to authenticated
  using (
    public.current_app_user_has_role('STUDENT')
    and institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.student_profiles sp
      where sp.id = placement_selection_decisions.student_id
        and sp.user_id = auth.uid()
        and sp.institution_id = placement_selection_decisions.institution_id
    )
    and exists (
      select 1
      from public.placement_selection_stages s
      where s.id = placement_selection_decisions.stage_id
        and s.institution_id = placement_selection_decisions.institution_id
        and s.status = 'RESULTS_PUBLISHED'
    )
  );

create or replace function public.placement_selection_write_required_audit(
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
    'PLACEMENT_SELECTION_STAGE',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_selection_rpc')
  );
end;
$$;

revoke all on function public.placement_selection_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

create or replace function public.create_placement_selection_stage(
  p_drive_id uuid,
  p_stage_type text,
  p_display_name text,
  p_sequence_no integer,
  p_scheduled_at timestamptz default null,
  p_stage_mode text default null,
  p_venue text default null,
  p_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_row public.placement_selection_stages%rowtype;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  v_name := nullif(btrim(coalesce(p_display_name, '')), '');
  if v_inst is null or p_drive_id is null or p_stage_type is null or v_name is null or p_sequence_no is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  select * into v_drive
  from public.placement_drives d
  where d.id = p_drive_id
    and d.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;

  begin
    insert into public.placement_selection_stages (
      institution_id, drive_id, stage_type, display_name, sequence_no,
      scheduled_at, stage_mode, venue, instructions, status, created_by, updated_by
    ) values (
      v_inst, p_drive_id, p_stage_type, v_name, p_sequence_no,
      p_scheduled_at, nullif(btrim(coalesce(p_stage_mode, '')), ''),
      nullif(btrim(coalesce(p_venue, '')), ''),
      nullif(btrim(coalesce(p_instructions, '')), ''),
      'DRAFT', auth.uid(), auth.uid()
    )
    returning * into v_row;
  exception
    when unique_violation then
      raise exception 'PLACEMENT_SELECTION_SEQUENCE_CONFLICT';
    when check_violation then
      raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end;

  perform public.placement_selection_write_required_audit(
    'PLACEMENT_SELECTION_STAGE_CREATED',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.update_placement_selection_stage_draft(
  p_id uuid,
  p_stage_type text,
  p_display_name text,
  p_sequence_no integer,
  p_scheduled_at timestamptz default null,
  p_stage_mode text default null,
  p_venue text default null,
  p_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_selection_stages%rowtype;
  v_row public.placement_selection_stages%rowtype;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  v_name := nullif(btrim(coalesce(p_display_name, '')), '');
  if v_inst is null or p_id is null or p_stage_type is null or v_name is null or p_sequence_no is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  select * into v_before
  from public.placement_selection_stages s
  where s.id = p_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'PLACEMENT_SELECTION_INVALID_TRANSITION';
  end if;

  begin
    update public.placement_selection_stages
    set
      stage_type = p_stage_type,
      display_name = v_name,
      sequence_no = p_sequence_no,
      scheduled_at = p_scheduled_at,
      stage_mode = nullif(btrim(coalesce(p_stage_mode, '')), ''),
      venue = nullif(btrim(coalesce(p_venue, '')), ''),
      instructions = nullif(btrim(coalesce(p_instructions, '')), ''),
      updated_by = auth.uid()
    where id = p_id
      and institution_id = v_inst
    returning * into v_row;
  exception
    when unique_violation then
      raise exception 'PLACEMENT_SELECTION_SEQUENCE_CONFLICT';
    when check_violation then
      raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end;

  perform public.placement_selection_write_required_audit(
    'PLACEMENT_SELECTION_STAGE_UPDATED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.transition_placement_selection_stage(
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
  v_before public.placement_selection_stages%rowtype;
  v_row public.placement_selection_stages%rowtype;
  v_action text;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  if p_next_status = 'RESULTS_PUBLISHED' and not public.is_placements_admin() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN_PUBLISH';
  end if;

  select * into v_before
  from public.placement_selection_stages s
  where s.id = p_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;
  if v_before.status <> p_expected_status then
    raise exception 'PLACEMENT_SELECTION_CONFLICT';
  end if;

  if (p_expected_status = 'DRAFT' and p_next_status in ('OPEN', 'CANCELLED'))
     or (p_expected_status = 'OPEN' and p_next_status in ('RESULTS_DRAFT', 'CANCELLED'))
     or (p_expected_status = 'RESULTS_DRAFT' and p_next_status in ('RESULTS_PUBLISHED', 'CANCELLED'))
     or (p_expected_status = 'RESULTS_PUBLISHED' and p_next_status in ('CLOSED', 'CANCELLED'))
  then
    v_allowed := true;
  end if;
  if not v_allowed then
    raise exception 'PLACEMENT_SELECTION_INVALID_TRANSITION';
  end if;

  if p_next_status = 'CANCELLED' and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  update public.placement_selection_stages
  set
    status = p_next_status,
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  v_action := case p_next_status
    when 'OPEN' then 'PLACEMENT_SELECTION_STAGE_OPENED'
    when 'RESULTS_DRAFT' then 'PLACEMENT_SELECTION_STAGE_RESULTS_DRAFT'
    when 'RESULTS_PUBLISHED' then 'PLACEMENT_SELECTION_STAGE_RESULTS_PUBLISHED'
    when 'CLOSED' then 'PLACEMENT_SELECTION_STAGE_CLOSED'
    when 'CANCELLED' then 'PLACEMENT_SELECTION_STAGE_CANCELLED'
    else 'PLACEMENT_SELECTION_STAGE_UPDATED'
  end;

  perform public.placement_selection_write_required_audit(
    v_action,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.generate_placement_selection_candidates(
  p_stage_id uuid,
  p_source text,
  p_source_ref_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_stage public.placement_selection_stages%rowtype;
  v_prev public.placement_selection_stages%rowtype;
  v_generated integer := 0;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_stage_id is null or p_source is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;
  if p_source not in (
    'REGISTERED', 'PRESENT', 'ASSESSMENT_QUALIFIED', 'PREVIOUS_STAGE', 'COMPANY_SHORTLIST'
  ) then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  select * into v_stage
  from public.placement_selection_stages s
  where s.id = p_stage_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;
  if v_stage.status not in ('OPEN', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_SELECTION_INVALID_TRANSITION';
  end if;

  if p_source = 'REGISTERED' then
    insert into public.placement_selection_candidates (
      institution_id, stage_id, drive_id, student_id, source, source_ref_id, created_by
    )
    select
      v_inst, v_stage.id, v_stage.drive_id, r.student_id, 'REGISTERED', null, auth.uid()
    from public.placement_registrations r
    where r.drive_id = v_stage.drive_id
      and r.institution_id = v_inst
      and r.status = 'REGISTERED'
    on conflict (stage_id, student_id) do nothing;
  elsif p_source = 'PRESENT' then
    insert into public.placement_selection_candidates (
      institution_id, stage_id, drive_id, student_id, source, source_ref_id, created_by
    )
    select
      v_inst, v_stage.id, v_stage.drive_id, a.student_id, 'PRESENT', null, auth.uid()
    from public.placement_drive_attendance a
    where a.drive_id = v_stage.drive_id
      and a.institution_id = v_inst
      and a.status = 'PRESENT'
    on conflict (stage_id, student_id) do nothing;
  elsif p_source = 'ASSESSMENT_QUALIFIED' then
    if p_source_ref_id is null then
      raise exception 'PLACEMENT_SELECTION_VALIDATION';
    end if;
    if not exists (
      select 1
      from public.placement_assessments pa
      where pa.id = p_source_ref_id
        and pa.drive_id = v_stage.drive_id
        and pa.institution_id = v_inst
        and pa.status = 'RESULTS_PUBLISHED'
    ) then
      raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
    end if;
    insert into public.placement_selection_candidates (
      institution_id, stage_id, drive_id, student_id, source, source_ref_id, created_by
    )
    select
      v_inst, v_stage.id, v_stage.drive_id, res.student_id, 'ASSESSMENT_QUALIFIED',
      p_source_ref_id, auth.uid()
    from public.placement_assessment_results res
    where res.assessment_id = p_source_ref_id
      and res.institution_id = v_inst
      and res.outcome = 'QUALIFIED'
    on conflict (stage_id, student_id) do nothing;
  elsif p_source = 'PREVIOUS_STAGE' then
    select * into v_prev
    from public.placement_selection_stages prev
    where prev.drive_id = v_stage.drive_id
      and prev.institution_id = v_inst
      and prev.sequence_no < v_stage.sequence_no
      and prev.status <> 'CANCELLED'
    order by prev.sequence_no desc
    limit 1;
    if not found then
      raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
    end if;
    insert into public.placement_selection_candidates (
      institution_id, stage_id, drive_id, student_id, source, source_ref_id, created_by
    )
    select
      v_inst, v_stage.id, v_stage.drive_id, d.student_id, 'PREVIOUS_STAGE', v_prev.id, auth.uid()
    from public.placement_selection_decisions d
    where d.stage_id = v_prev.id
      and d.institution_id = v_inst
      and d.decision = 'PROGRESSED'
    on conflict (stage_id, student_id) do nothing;
  elsif p_source = 'COMPANY_SHORTLIST' then
    -- Company shortlist rows are added via decision import / explicit upsert path only.
    -- Generate validates stage readiness and returns zero generated rows.
    v_generated := 0;
  end if;

  if p_source <> 'COMPANY_SHORTLIST' then
    get diagnostics v_generated = row_count;
  end if;

  perform public.placement_selection_write_required_audit(
    'PLACEMENT_SELECTION_CANDIDATES_GENERATED',
    v_stage.id,
    null,
    jsonb_build_object(
      'stage_id', v_stage.id,
      'source', p_source,
      'source_ref_id', p_source_ref_id,
      'generated', v_generated
    ),
    null
  );

  return jsonb_build_object(
    'generated', v_generated,
    'stage_id', v_stage.id,
    'source', p_source,
    'source_ref_id', p_source_ref_id
  );
end;
$$;

create or replace function public.upsert_placement_selection_decision(
  p_stage_id uuid,
  p_student_id uuid,
  p_decision text,
  p_remarks text default null,
  p_reason text default null,
  p_gd_group_code text default null,
  p_ensure_company_shortlist boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_stage public.placement_selection_stages%rowtype;
  v_candidate public.placement_selection_candidates%rowtype;
  v_before public.placement_selection_decisions%rowtype;
  v_row public.placement_selection_decisions%rowtype;
  v_decision text;
  v_remarks text;
  v_group text;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  v_decision := nullif(btrim(coalesce(p_decision, '')), '');
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');
  v_group := nullif(btrim(coalesce(p_gd_group_code, '')), '');
  if v_inst is null or p_stage_id is null or p_student_id is null or v_decision is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;
  if v_decision not in (
    'PENDING', 'PROGRESSED', 'NOT_PROGRESSED', 'ON_HOLD', 'ABSENT', 'WITHDRAWN'
  ) then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  select * into v_stage
  from public.placement_selection_stages s
  where s.id = p_stage_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;
  if v_stage.status not in ('OPEN', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_SELECTION_INVALID_TRANSITION';
  end if;

  if not exists (
    select 1
    from public.student_profiles sp
    where sp.id = p_student_id
      and sp.institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_SELECTION_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_candidate
  from public.placement_selection_candidates c
  where c.stage_id = p_stage_id
    and c.student_id = p_student_id
    and c.institution_id = v_inst
  for update;

  if not found then
    if coalesce(p_ensure_company_shortlist, false) then
      begin
        insert into public.placement_selection_candidates (
          institution_id, stage_id, drive_id, student_id, source, source_ref_id,
          gd_group_code, created_by
        ) values (
          v_inst, p_stage_id, v_stage.drive_id, p_student_id, 'COMPANY_SHORTLIST', null,
          v_group, auth.uid()
        )
        returning * into v_candidate;
      exception
        when unique_violation then
          select * into v_candidate
          from public.placement_selection_candidates c
          where c.stage_id = p_stage_id
            and c.student_id = p_student_id
            and c.institution_id = v_inst;
      end;
    else
      raise exception 'PLACEMENT_SELECTION_PARTICIPANT_NOT_FOUND';
    end if;
  elsif v_group is not null and v_stage.stage_type = 'GROUP_DISCUSSION' then
    update public.placement_selection_candidates
    set gd_group_code = v_group
    where id = v_candidate.id
      and institution_id = v_inst
    returning * into v_candidate;
  end if;

  select * into v_before
  from public.placement_selection_decisions d
  where d.stage_id = p_stage_id
    and d.student_id = p_student_id
    and d.institution_id = v_inst
  for update;

  if found then
    if v_before.decision is distinct from v_decision
       and nullif(btrim(coalesce(p_reason, '')), '') is null
       and v_before.decision <> 'PENDING'
    then
      raise exception 'PLACEMENT_SELECTION_CORRECTION_REASON_REQUIRED';
    end if;

    update public.placement_selection_decisions
    set
      decision = v_decision,
      remarks = v_remarks,
      updated_by = auth.uid(),
      correction_reason = case
        when v_before.decision is distinct from v_decision
             and v_before.decision <> 'PENDING'
        then nullif(btrim(coalesce(p_reason, '')), '')
        else v_before.correction_reason
      end
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  else
    insert into public.placement_selection_decisions (
      institution_id, stage_id, candidate_id, student_id, decision, remarks,
      entered_by, updated_by, correction_reason
    ) values (
      v_inst, p_stage_id, v_candidate.id, p_student_id, v_decision, v_remarks,
      auth.uid(), auth.uid(), null
    )
    returning * into v_row;
  end if;

  perform public.placement_selection_write_required_audit(
    'PLACEMENT_SELECTION_DECISION_UPSERTED',
    v_row.id,
    case when v_before.id is null then null else to_jsonb(v_before) end,
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.create_placement_selection_stage(uuid, text, text, integer, timestamptz, text, text, text)
  from public, anon;
grant execute on function public.create_placement_selection_stage(uuid, text, text, integer, timestamptz, text, text, text)
  to authenticated;

revoke all on function public.update_placement_selection_stage_draft(uuid, text, text, integer, timestamptz, text, text, text)
  from public, anon;
grant execute on function public.update_placement_selection_stage_draft(uuid, text, text, integer, timestamptz, text, text, text)
  to authenticated;

revoke all on function public.transition_placement_selection_stage(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_placement_selection_stage(uuid, text, text, text)
  to authenticated;

revoke all on function public.generate_placement_selection_candidates(uuid, text, uuid)
  from public, anon;
grant execute on function public.generate_placement_selection_candidates(uuid, text, uuid)
  to authenticated;

revoke all on function public.upsert_placement_selection_decision(uuid, uuid, text, text, text, text, boolean)
  from public, anon;
grant execute on function public.upsert_placement_selection_decision(uuid, uuid, text, text, text, text, boolean)
  to authenticated;
