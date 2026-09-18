-- ISSM College OS
-- Placement Phase 6: Assessment & Results
-- Additive only. Does not invent Placement Head or Placement Officer database roles.
-- Does not implement Phase 7 shortlisting, offers, or online exam engines.
-- Mutations via SECURITY DEFINER RPCs only. Final RESULTS_PUBLISHED requires is_placements_admin().

-- Supports composite FKs (id, institution_id) on drives / assessments / participants.
create unique index if not exists placement_drives_id_institution_uidx
  on public.placement_drives (id, institution_id);

create table public.placement_assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  name text not null,
  assessment_type text not null,
  assessment_mode text not null default 'OFFLINE',
  scoring_mode text not null,
  scheduled_at timestamptz,
  max_marks numeric(10, 2),
  qualifying_marks numeric(10, 2),
  instructions text,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_assessments_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_assessments_name_not_blank check (length(btrim(name)) > 0),
  constraint placement_assessments_type_check check (
    assessment_type in (
      'APTITUDE',
      'TECHNICAL',
      'CODING',
      'COMMUNICATION',
      'GROUP_DISCUSSION',
      'COMPANY_TEST',
      'OTHER'
    )
  ),
  constraint placement_assessments_mode_check check (
    assessment_mode in ('ONLINE', 'OFFLINE', 'HYBRID')
  ),
  constraint placement_assessments_scoring_mode_check check (
    scoring_mode in ('NUMERIC', 'OUTCOME_ONLY')
  ),
  constraint placement_assessments_status_check check (
    status in ('DRAFT', 'SCHEDULED', 'COMPLETED', 'RESULTS_DRAFT', 'RESULTS_PUBLISHED', 'CANCELLED')
  ),
  constraint placement_assessments_max_marks_check check (
    max_marks is null or max_marks > 0
  ),
  constraint placement_assessments_qualifying_marks_check check (
    qualifying_marks is null or qualifying_marks >= 0
  ),
  constraint placement_assessments_qualifying_vs_max_check check (
    qualifying_marks is null
    or max_marks is null
    or qualifying_marks <= max_marks
  ),
  constraint placement_assessments_numeric_requires_max check (
    scoring_mode <> 'NUMERIC' or max_marks is not null
  ),
  constraint placement_assessments_instructions_len_check check (
    instructions is null or char_length(instructions) <= 4000
  )
);

create unique index placement_assessments_id_institution_uidx
  on public.placement_assessments (id, institution_id);
create index placement_assessments_institution_drive_idx
  on public.placement_assessments (institution_id, drive_id, created_at desc);
create index placement_assessments_institution_status_idx
  on public.placement_assessments (institution_id, status);

comment on table public.placement_assessments is
  'Placement Drive assessment master. Optional per drive. Mutations use Phase 6 RPCs only.';

create trigger placement_assessments_set_updated_at
before update on public.placement_assessments
for each row execute function public.set_updated_at();

create table public.placement_assessment_participants (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  assessment_id uuid not null references public.placement_assessments (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  source text not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_assessment_participants_assessment_institution_fkey
    foreign key (assessment_id, institution_id)
    references public.placement_assessments (id, institution_id)
    on delete restrict,
  constraint placement_assessment_participants_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_assessment_participants_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint placement_assessment_participants_source_check check (
    source in ('REGISTERED', 'PRESENT')
  )
);

create unique index placement_assessment_participants_assessment_student_uidx
  on public.placement_assessment_participants (assessment_id, student_id);
create unique index placement_assessment_participants_id_assessment_student_institution_uidx
  on public.placement_assessment_participants (id, assessment_id, student_id, institution_id);
create index placement_assessment_participants_institution_assessment_idx
  on public.placement_assessment_participants (institution_id, assessment_id);
create index placement_assessment_participants_student_idx
  on public.placement_assessment_participants (student_id);

comment on table public.placement_assessment_participants is
  'Assessment roster. student_id is public.student_profiles.id. Generated from drive registrations/attendance.';

create table public.placement_assessment_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  assessment_id uuid not null references public.placement_assessments (id) on delete restrict,
  participant_id uuid not null references public.placement_assessment_participants (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  score numeric(10, 2),
  outcome text not null,
  entered_at timestamptz not null default now(),
  entered_by uuid references public.users (id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  correction_reason text,
  constraint placement_assessment_results_assessment_institution_fkey
    foreign key (assessment_id, institution_id)
    references public.placement_assessments (id, institution_id)
    on delete restrict,
  constraint placement_assessment_results_participant_consistency_fkey
    foreign key (participant_id, assessment_id, student_id, institution_id)
    references public.placement_assessment_participants (id, assessment_id, student_id, institution_id)
    on delete restrict,
  constraint placement_assessment_results_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint placement_assessment_results_outcome_check check (
    outcome in ('QUALIFIED', 'NOT_QUALIFIED', 'ABSENT', 'RESULT_PENDING')
  ),
  constraint placement_assessment_results_score_nonneg_check check (
    score is null or score >= 0
  ),
  constraint placement_assessment_results_correction_reason_len_check check (
    correction_reason is null or char_length(correction_reason) <= 500
  )
);

create unique index placement_assessment_results_assessment_student_uidx
  on public.placement_assessment_results (assessment_id, student_id);
create index placement_assessment_results_institution_assessment_idx
  on public.placement_assessment_results (institution_id, assessment_id, updated_at desc);
create index placement_assessment_results_student_idx
  on public.placement_assessment_results (student_id);

comment on table public.placement_assessment_results is
  'One result row per assessment participant. Draft until assessment status is RESULTS_PUBLISHED.';

create trigger placement_assessment_results_set_updated_at
before update on public.placement_assessment_results
for each row execute function public.set_updated_at();

revoke all on table public.placement_assessments from public, anon, authenticated;
revoke all on table public.placement_assessment_participants from public, anon, authenticated;
revoke all on table public.placement_assessment_results from public, anon, authenticated;
grant select on table public.placement_assessments to authenticated;
grant select on table public.placement_assessment_participants to authenticated;
grant select on table public.placement_assessment_results to authenticated;

alter table public.placement_assessments enable row level security;
alter table public.placement_assessments force row level security;
alter table public.placement_assessment_participants enable row level security;
alter table public.placement_assessment_participants force row level security;
alter table public.placement_assessment_results enable row level security;
alter table public.placement_assessment_results force row level security;

create policy placement_assessments_select_operator
on public.placement_assessments
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_assessments_select_own_student
on public.placement_assessments
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.placement_assessment_participants p
    join public.student_profiles sp on sp.id = p.student_id
    where p.assessment_id = placement_assessments.id
      and p.institution_id = placement_assessments.institution_id
      and sp.user_id = auth.uid()
      and sp.institution_id = public.current_app_user_institution_id()
  )
);

create policy placement_assessment_participants_select_operator
on public.placement_assessment_participants
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_assessment_participants_select_own_student
on public.placement_assessment_participants
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and student_id in (
    select sp.id
    from public.student_profiles sp
    where sp.user_id = auth.uid()
      and sp.institution_id = public.current_app_user_institution_id()
  )
);

create policy placement_assessment_results_select_operator
on public.placement_assessment_results
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_assessment_results_select_own_published_student
on public.placement_assessment_results
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and student_id in (
    select sp.id
    from public.student_profiles sp
    where sp.user_id = auth.uid()
      and sp.institution_id = public.current_app_user_institution_id()
  )
  and exists (
    select 1
    from public.placement_assessments a
    where a.id = placement_assessment_results.assessment_id
      and a.institution_id = placement_assessment_results.institution_id
      and a.status = 'RESULTS_PUBLISHED'
  )
);

create or replace function public.placement_assessment_write_required_audit(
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
    'PLACEMENT_ASSESSMENT',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_assessment_rpc')
  );
end;
$$;

revoke all on function public.placement_assessment_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

create or replace function public.create_placement_assessment(
  p_drive_id uuid,
  p_name text,
  p_assessment_type text,
  p_assessment_mode text,
  p_scoring_mode text,
  p_scheduled_at timestamptz default null,
  p_max_marks numeric default null,
  p_qualifying_marks numeric default null,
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
  v_row public.placement_assessments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if p_drive_id is null or nullif(btrim(coalesce(p_name, '')), '') is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_drive
  from public.placement_drives d
  where d.id = p_drive_id
    and d.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_DRIVE_NOT_FOUND';
  end if;
  if v_drive.status = 'CANCELLED' then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  insert into public.placement_assessments (
    institution_id, drive_id, name, assessment_type, assessment_mode, scoring_mode,
    scheduled_at, max_marks, qualifying_marks, instructions, status, created_by, updated_by
  ) values (
    v_inst,
    p_drive_id,
    btrim(p_name),
    p_assessment_type,
    coalesce(nullif(btrim(coalesce(p_assessment_mode, '')), ''), 'OFFLINE'),
    p_scoring_mode,
    p_scheduled_at,
    p_max_marks,
    p_qualifying_marks,
    nullif(btrim(coalesce(p_instructions, '')), ''),
    'DRAFT',
    auth.uid(),
    auth.uid()
  )
  returning * into v_row;

  perform public.placement_assessment_write_required_audit(
    'PLACEMENT_ASSESSMENT_CREATED',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.update_placement_assessment_draft(
  p_id uuid,
  p_name text,
  p_assessment_type text,
  p_assessment_mode text,
  p_scoring_mode text,
  p_scheduled_at timestamptz default null,
  p_max_marks numeric default null,
  p_qualifying_marks numeric default null,
  p_instructions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_assessments%rowtype;
  v_row public.placement_assessments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_before
  from public.placement_assessments a
  where a.id = p_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_NOT_FOUND';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'PLACEMENT_ASSESSMENT_DRAFT_ONLY';
  end if;

  update public.placement_assessments
  set
    name = btrim(p_name),
    assessment_type = p_assessment_type,
    assessment_mode = coalesce(nullif(btrim(coalesce(p_assessment_mode, '')), ''), 'OFFLINE'),
    scoring_mode = p_scoring_mode,
    scheduled_at = p_scheduled_at,
    max_marks = p_max_marks,
    qualifying_marks = p_qualifying_marks,
    instructions = nullif(btrim(coalesce(p_instructions, '')), ''),
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_assessment_write_required_audit(
    'PLACEMENT_ASSESSMENT_UPDATED',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.transition_placement_assessment(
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
  v_before public.placement_assessments%rowtype;
  v_row public.placement_assessments%rowtype;
  v_action text;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  if p_next_status = 'RESULTS_PUBLISHED' and not public.is_placements_admin() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN_PUBLISH';
  end if;

  select * into v_before
  from public.placement_assessments a
  where a.id = p_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_NOT_FOUND';
  end if;
  if v_before.status <> p_expected_status then
    raise exception 'PLACEMENT_ASSESSMENT_CONFLICT';
  end if;

  if (p_expected_status = 'DRAFT' and p_next_status in ('SCHEDULED', 'CANCELLED'))
     or (p_expected_status = 'SCHEDULED' and p_next_status in ('COMPLETED', 'CANCELLED'))
     or (p_expected_status = 'COMPLETED' and p_next_status in ('RESULTS_DRAFT', 'CANCELLED'))
     or (p_expected_status = 'RESULTS_DRAFT' and p_next_status in ('RESULTS_PUBLISHED', 'CANCELLED'))
  then
    v_allowed := true;
  end if;
  if not v_allowed then
    raise exception 'PLACEMENT_ASSESSMENT_INVALID_TRANSITION';
  end if;

  if p_next_status = 'CANCELLED' and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  update public.placement_assessments
  set
    status = p_next_status,
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  v_action := case p_next_status
    when 'SCHEDULED' then 'PLACEMENT_ASSESSMENT_SCHEDULED'
    when 'COMPLETED' then 'PLACEMENT_ASSESSMENT_COMPLETED'
    when 'RESULTS_DRAFT' then 'PLACEMENT_ASSESSMENT_RESULTS_DRAFT'
    when 'RESULTS_PUBLISHED' then 'PLACEMENT_ASSESSMENT_RESULTS_PUBLISHED'
    when 'CANCELLED' then 'PLACEMENT_ASSESSMENT_CANCELLED'
    else 'PLACEMENT_ASSESSMENT_UPDATED'
  end;

  perform public.placement_assessment_write_required_audit(
    v_action,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.generate_placement_assessment_participants(
  p_assessment_id uuid,
  p_source text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_assessment public.placement_assessments%rowtype;
  v_generated integer := 0;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_assessment_id is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;
  if p_source is null or p_source not in ('REGISTERED', 'PRESENT') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_assessment
  from public.placement_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_NOT_FOUND';
  end if;
  if v_assessment.status not in ('SCHEDULED', 'COMPLETED', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  if p_source = 'REGISTERED' then
    insert into public.placement_assessment_participants (
      institution_id, assessment_id, drive_id, student_id, source, created_by
    )
    select
      v_inst,
      v_assessment.id,
      v_assessment.drive_id,
      r.student_id,
      'REGISTERED',
      auth.uid()
    from public.placement_registrations r
    where r.drive_id = v_assessment.drive_id
      and r.institution_id = v_inst
      and r.status = 'REGISTERED'
    on conflict (assessment_id, student_id) do nothing;
  else
    insert into public.placement_assessment_participants (
      institution_id, assessment_id, drive_id, student_id, source, created_by
    )
    select
      v_inst,
      v_assessment.id,
      v_assessment.drive_id,
      a.student_id,
      'PRESENT',
      auth.uid()
    from public.placement_drive_attendance a
    where a.drive_id = v_assessment.drive_id
      and a.institution_id = v_inst
      and a.status = 'PRESENT'
    on conflict (assessment_id, student_id) do nothing;
  end if;

  get diagnostics v_generated = row_count;

  insert into public.placement_assessment_results (
    institution_id, assessment_id, participant_id, student_id, score, outcome, entered_by, updated_by
  )
  select
    p.institution_id,
    p.assessment_id,
    p.id,
    p.student_id,
    null,
    'RESULT_PENDING',
    auth.uid(),
    auth.uid()
  from public.placement_assessment_participants p
  where p.assessment_id = v_assessment.id
    and p.institution_id = v_inst
  on conflict (assessment_id, student_id) do nothing;

  perform public.placement_assessment_write_required_audit(
    'PLACEMENT_ASSESSMENT_PARTICIPANTS_GENERATED',
    v_assessment.id,
    null,
    jsonb_build_object(
      'assessment_id', v_assessment.id,
      'source', p_source,
      'generated', v_generated
    ),
    null
  );

  return jsonb_build_object('generated', v_generated, 'assessment_id', v_assessment.id, 'source', p_source);
end;
$$;

create or replace function public.upsert_placement_assessment_result(
  p_assessment_id uuid,
  p_student_id uuid,
  p_score numeric default null,
  p_outcome text default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_assessment public.placement_assessments%rowtype;
  v_participant public.placement_assessment_participants%rowtype;
  v_before public.placement_assessment_results%rowtype;
  v_row public.placement_assessment_results%rowtype;
  v_outcome text;
  v_score numeric;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_assessment_id is null or p_student_id is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_assessment
  from public.placement_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_NOT_FOUND';
  end if;
  if v_assessment.status not in ('COMPLETED', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;
  if v_assessment.status = 'RESULTS_PUBLISHED' then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  select * into v_participant
  from public.placement_assessment_participants p
  where p.assessment_id = p_assessment_id
    and p.student_id = p_student_id
    and p.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_PARTICIPANT_NOT_FOUND';
  end if;

  v_score := p_score;
  v_outcome := nullif(btrim(coalesce(p_outcome, '')), '');

  if v_outcome = 'ABSENT' then
    v_score := null;
  elsif v_assessment.scoring_mode = 'NUMERIC' then
    if v_outcome is distinct from 'ABSENT' then
      if v_score is null then
        raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
      end if;
      if v_score < 0 or (v_assessment.max_marks is not null and v_score > v_assessment.max_marks) then
        raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
      end if;
      if v_assessment.qualifying_marks is not null then
        if v_score >= v_assessment.qualifying_marks then
          v_outcome := 'QUALIFIED';
        else
          v_outcome := 'NOT_QUALIFIED';
        end if;
      elsif v_outcome is null then
        v_outcome := 'RESULT_PENDING';
      end if;
    end if;
  else
    if v_outcome is null or v_outcome not in ('QUALIFIED', 'NOT_QUALIFIED', 'ABSENT', 'RESULT_PENDING') then
      raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
    end if;
    v_score := null;
  end if;

  if v_outcome is null or v_outcome not in ('QUALIFIED', 'NOT_QUALIFIED', 'ABSENT', 'RESULT_PENDING') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_before
  from public.placement_assessment_results r
  where r.assessment_id = p_assessment_id
    and r.student_id = p_student_id
    and r.institution_id = v_inst
  for update;

  if found then
    if v_before.outcome is distinct from 'RESULT_PENDING'
       and (v_before.score is distinct from v_score or v_before.outcome is distinct from v_outcome)
       and nullif(btrim(coalesce(p_reason, '')), '') is null
    then
      raise exception 'PLACEMENT_ASSESSMENT_CORRECTION_REASON_REQUIRED';
    end if;

    update public.placement_assessment_results
    set
      score = v_score,
      outcome = v_outcome,
      updated_by = auth.uid(),
      correction_reason = case
        when v_before.outcome is distinct from 'RESULT_PENDING'
          and (v_before.score is distinct from v_score or v_before.outcome is distinct from v_outcome)
        then nullif(btrim(coalesce(p_reason, '')), '')
        else v_before.correction_reason
      end
    where id = v_before.id
    returning * into v_row;
  else
    insert into public.placement_assessment_results (
      institution_id, assessment_id, participant_id, student_id,
      score, outcome, entered_by, updated_by, correction_reason
    ) values (
      v_inst,
      p_assessment_id,
      v_participant.id,
      p_student_id,
      v_score,
      v_outcome,
      auth.uid(),
      auth.uid(),
      null
    )
    returning * into v_row;
  end if;

  perform public.placement_assessment_write_required_audit(
    'PLACEMENT_ASSESSMENT_RESULT_UPSERTED',
    v_row.id,
    case when v_before.id is null then null else to_jsonb(v_before) end,
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.create_placement_assessment(uuid, text, text, text, text, timestamptz, numeric, numeric, text)
  from public, anon;
grant execute on function public.create_placement_assessment(uuid, text, text, text, text, timestamptz, numeric, numeric, text)
  to authenticated;

revoke all on function public.update_placement_assessment_draft(uuid, text, text, text, text, timestamptz, numeric, numeric, text)
  from public, anon;
grant execute on function public.update_placement_assessment_draft(uuid, text, text, text, text, timestamptz, numeric, numeric, text)
  to authenticated;

revoke all on function public.transition_placement_assessment(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_placement_assessment(uuid, text, text, text)
  to authenticated;

revoke all on function public.generate_placement_assessment_participants(uuid, text)
  from public, anon;
grant execute on function public.generate_placement_assessment_participants(uuid, text)
  to authenticated;

revoke all on function public.upsert_placement_assessment_result(uuid, uuid, numeric, text, text)
  from public, anon;
grant execute on function public.upsert_placement_assessment_result(uuid, uuid, numeric, text, text)
  to authenticated;
