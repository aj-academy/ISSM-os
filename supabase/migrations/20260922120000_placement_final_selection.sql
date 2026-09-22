-- ISSM College OS
-- Placement Phase 9 Step 1: Final Selection (company-final outcome for a drive)
-- Additive only. Does not invent Placement Head / Placement Officer database roles.
-- Does not implement Offers (P10), Joining, notifications, or UI.
-- Does not auto-write P7 decisions or consume P8 recommendations as hire outcomes.
-- Does not auto-complete placement_drives.
-- Mutations via SECURITY DEFINER RPCs only.
--
-- Source authority: terminal P7 stage (max sequence_no among non-CANCELLED stages)
--   → placement_selection_candidates with decision PROGRESSED
--   → placement_final_selection_results
--
-- PGRST embed hints (services MUST use when nesting):
--   placement_drives!placement_final_selections_drive_id_fkey
--   placement_final_selections!placement_final_selection_results_final_selection_id_fkey
--   placement_selection_stages!placement_final_selection_results_source_stage_id_fkey
-- Student human identifiers for staff: list_placement_final_selection_result_identifiers
--   (does NOT broaden student_profiles RLS).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.placement_final_selections (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  status text not null default 'DRAFT',
  published_at timestamptz,
  published_by uuid references public.users (id) on delete restrict,
  closed_at timestamptz,
  closed_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_final_selections_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_final_selections_status_check check (
    status in ('DRAFT', 'RESULTS_DRAFT', 'PUBLISHED', 'CLOSED')
  ),
  constraint placement_final_selections_published_fields_check check (
    (status in ('DRAFT', 'RESULTS_DRAFT') and published_at is null and published_by is null)
    or (status in ('PUBLISHED', 'CLOSED') and published_at is not null and published_by is not null)
  ),
  constraint placement_final_selections_closed_fields_check check (
    (status <> 'CLOSED' and closed_at is null and closed_by is null)
    or (status = 'CLOSED' and closed_at is not null and closed_by is not null)
  )
);

create unique index placement_final_selections_drive_uidx
  on public.placement_final_selections (drive_id);
create unique index placement_final_selections_id_institution_uidx
  on public.placement_final_selections (id, institution_id);
create unique index placement_final_selections_id_drive_institution_uidx
  on public.placement_final_selections (id, drive_id, institution_id);
create index placement_final_selections_institution_status_idx
  on public.placement_final_selections (institution_id, status);

comment on table public.placement_final_selections is
  'Phase 9 company-final selection header per drive. One row per drive.';

create trigger placement_final_selections_set_updated_at
before update on public.placement_final_selections
for each row execute function public.set_updated_at();

create table public.placement_final_selection_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  final_selection_id uuid not null references public.placement_final_selections (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  source_stage_id uuid not null references public.placement_selection_stages (id) on delete restrict,
  source_candidate_id uuid not null,
  status text not null,
  selected_role text,
  selected_location text,
  selection_date date,
  remarks text,
  correction_reason text,
  corrected_at timestamptz,
  corrected_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_final_selection_results_header_institution_fkey
    foreign key (final_selection_id, institution_id)
    references public.placement_final_selections (id, institution_id)
    on delete restrict,
  constraint placement_final_selection_results_header_drive_institution_fkey
    foreign key (final_selection_id, drive_id, institution_id)
    references public.placement_final_selections (id, drive_id, institution_id)
    on delete restrict,
  constraint placement_final_selection_results_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_final_selection_results_stage_institution_fkey
    foreign key (source_stage_id, institution_id)
    references public.placement_selection_stages (id, institution_id)
    on delete restrict,
  constraint placement_final_selection_results_candidate_consistency_fkey
    foreign key (source_candidate_id, source_stage_id, student_id, institution_id)
    references public.placement_selection_candidates (id, stage_id, student_id, institution_id)
    on delete restrict,
  constraint placement_final_selection_results_status_check check (
    status in ('SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN')
  ),
  constraint placement_final_selection_results_role_len_check check (
    selected_role is null or char_length(selected_role) <= 160
  ),
  constraint placement_final_selection_results_location_len_check check (
    selected_location is null or char_length(selected_location) <= 160
  ),
  constraint placement_final_selection_results_remarks_len_check check (
    remarks is null or char_length(remarks) <= 4000
  ),
  constraint placement_final_selection_results_correction_reason_len_check check (
    correction_reason is null or char_length(correction_reason) <= 500
  ),
  constraint placement_final_selection_results_correction_fields_check check (
    (correction_reason is null and corrected_at is null and corrected_by is null)
    or (correction_reason is not null and corrected_at is not null and corrected_by is not null)
  )
);

create unique index placement_final_selection_results_drive_student_uidx
  on public.placement_final_selection_results (drive_id, student_id);
create unique index placement_final_selection_results_id_institution_uidx
  on public.placement_final_selection_results (id, institution_id);
create index placement_final_selection_results_institution_header_idx
  on public.placement_final_selection_results (institution_id, final_selection_id);
create index placement_final_selection_results_institution_student_idx
  on public.placement_final_selection_results (institution_id, student_id);
create index placement_final_selection_results_institution_status_idx
  on public.placement_final_selection_results (institution_id, status);

comment on table public.placement_final_selection_results is
  'Phase 9 company-final outcome per drive+student. Lineage required from terminal P7 PROGRESSED candidate. Unresolved = no row.';

create trigger placement_final_selection_results_set_updated_at
before update on public.placement_final_selection_results
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------------

revoke all on table public.placement_final_selections from public, anon, authenticated;
revoke all on table public.placement_final_selection_results from public, anon, authenticated;

grant select on table public.placement_final_selections to authenticated;
grant select on table public.placement_final_selection_results to authenticated;

alter table public.placement_final_selections enable row level security;
alter table public.placement_final_selections force row level security;
alter table public.placement_final_selection_results enable row level security;
alter table public.placement_final_selection_results force row level security;

create policy placement_final_selections_select_operator
  on public.placement_final_selections
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

-- Students do not SELECT the header table directly; published visibility is via results policy / list_own RPC.

create policy placement_final_selection_results_select_operator
  on public.placement_final_selection_results
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_final_selection_results_select_own_published_student
  on public.placement_final_selection_results
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_student()
    and student_id = (
      select sp.id
      from public.student_profiles sp
      where sp.user_id = auth.uid()
        and sp.institution_id = public.current_app_user_institution_id()
      limit 1
    )
    and exists (
      select 1
      from public.placement_final_selections fs
      where fs.id = final_selection_id
        and fs.institution_id = institution_id
        and fs.status in ('PUBLISHED', 'CLOSED')
    )
  );

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------

create or replace function public.placement_final_selection_write_required_audit(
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
    'PLACEMENT_FINAL_SELECTION',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_final_selection_rpc')
  );
end;
$$;

revoke all on function public.placement_final_selection_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared guards
-- ---------------------------------------------------------------------------

create or replace function public.placement_final_selection_require_operator()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_FINAL_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;
  return v_inst;
end;
$$;

revoke all on function public.placement_final_selection_require_operator() from public, anon, authenticated;

create or replace function public.placement_final_selection_resolve_terminal_stage(
  p_drive_id uuid,
  p_institution_id uuid
)
returns public.placement_selection_stages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stage public.placement_selection_stages%rowtype;
begin
  select * into v_stage
  from public.placement_selection_stages s
  where s.drive_id = p_drive_id
    and s.institution_id = p_institution_id
    and s.status <> 'CANCELLED'
  order by s.sequence_no desc
  limit 1
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_TERMINAL_STAGE_MISSING';
  end if;
  return v_stage;
end;
$$;

revoke all on function public.placement_final_selection_resolve_terminal_stage(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.placement_final_selection_assert_pool_candidate(
  p_drive_id uuid,
  p_student_id uuid,
  p_institution_id uuid,
  p_require_publish_ready boolean default false
)
returns public.placement_selection_candidates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stage public.placement_selection_stages%rowtype;
  v_candidate public.placement_selection_candidates%rowtype;
  v_decision text;
begin
  v_stage := public.placement_final_selection_resolve_terminal_stage(p_drive_id, p_institution_id);

  if p_require_publish_ready then
    if v_stage.status not in ('RESULTS_PUBLISHED', 'CLOSED') then
      raise exception 'PLACEMENT_FINAL_SELECTION_TERMINAL_NOT_PUBLISHED';
    end if;
  else
    if v_stage.status not in ('RESULTS_DRAFT', 'RESULTS_PUBLISHED', 'CLOSED') then
      raise exception 'PLACEMENT_FINAL_SELECTION_PREP_GATE';
    end if;
  end if;

  select * into v_candidate
  from public.placement_selection_candidates c
  where c.stage_id = v_stage.id
    and c.student_id = p_student_id
    and c.institution_id = p_institution_id
    and c.drive_id = p_drive_id
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_IN_POOL';
  end if;

  select d.decision into v_decision
  from public.placement_selection_decisions d
  where d.stage_id = v_stage.id
    and d.student_id = p_student_id
    and d.institution_id = p_institution_id;

  if v_decision is distinct from 'PROGRESSED' then
    raise exception 'PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_PROGRESSED';
  end if;

  return v_candidate;
end;
$$;

revoke all on function public.placement_final_selection_assert_pool_candidate(uuid, uuid, uuid, boolean)
  from public, anon, authenticated;

create or replace function public.placement_final_selection_lock_header(
  p_id uuid,
  p_institution_id uuid
)
returns public.placement_final_selections
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.placement_final_selections%rowtype;
begin
  select * into v_row
  from public.placement_final_selections fs
  where fs.id = p_id
    and fs.institution_id = p_institution_id
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;
  return v_row;
end;
$$;

revoke all on function public.placement_final_selection_lock_header(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Mutations
-- ---------------------------------------------------------------------------

create or replace function public.create_or_get_placement_final_selection(
  p_drive_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_stage public.placement_selection_stages%rowtype;
  v_row public.placement_final_selections%rowtype;
  v_created boolean := false;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_drive_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  select * into v_drive
  from public.placement_drives d
  where d.id = p_drive_id
    and d.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;
  if v_drive.status in ('CANCELLED', 'COMPLETED') then
    raise exception 'PLACEMENT_FINAL_SELECTION_DRIVE_FROZEN';
  end if;

  -- Prep gate: terminal stage must be RESULTS_DRAFT / RESULTS_PUBLISHED / CLOSED
  v_stage := public.placement_final_selection_resolve_terminal_stage(p_drive_id, v_inst);
  if v_stage.status not in ('RESULTS_DRAFT', 'RESULTS_PUBLISHED', 'CLOSED') then
    raise exception 'PLACEMENT_FINAL_SELECTION_PREP_GATE';
  end if;

  select * into v_row
  from public.placement_final_selections fs
  where fs.drive_id = p_drive_id
    and fs.institution_id = v_inst
  for update;

  if not found then
    insert into public.placement_final_selections (
      institution_id, drive_id, status, created_by, updated_by
    ) values (
      v_inst, p_drive_id, 'DRAFT', auth.uid(), auth.uid()
    )
    returning * into v_row;
    v_created := true;

    perform public.placement_final_selection_write_required_audit(
      'PLACEMENT_FINAL_SELECTION_CREATED',
      v_row.id,
      null,
      to_jsonb(v_row),
      null
    );
  end if;

  return to_jsonb(v_row) || jsonb_build_object('created', v_created);
end;
$$;

create or replace function public.transition_placement_final_selection(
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
  v_before public.placement_final_selections%rowtype;
  v_row public.placement_final_selections%rowtype;
  v_stage public.placement_selection_stages%rowtype;
  v_pool_count integer;
  v_result_count integer;
  v_missing integer;
  v_action text;
  v_allowed boolean := false;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  if p_next_status = 'PUBLISHED' and not public.is_placements_admin() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN_PUBLISH';
  end if;

  v_before := public.placement_final_selection_lock_header(p_id, v_inst);
  if v_before.status <> p_expected_status then
    raise exception 'PLACEMENT_FINAL_SELECTION_CONFLICT';
  end if;

  if (p_expected_status = 'DRAFT' and p_next_status = 'RESULTS_DRAFT')
     or (p_expected_status = 'RESULTS_DRAFT' and p_next_status = 'PUBLISHED')
     or (p_expected_status = 'PUBLISHED' and p_next_status = 'CLOSED')
  then
    v_allowed := true;
  end if;
  if not v_allowed then
    raise exception 'PLACEMENT_FINAL_SELECTION_INVALID_TRANSITION';
  end if;

  v_stage := public.placement_final_selection_resolve_terminal_stage(v_before.drive_id, v_inst);

  if p_next_status = 'RESULTS_DRAFT' then
    if v_stage.status not in ('RESULTS_DRAFT', 'RESULTS_PUBLISHED', 'CLOSED') then
      raise exception 'PLACEMENT_FINAL_SELECTION_PREP_GATE';
    end if;
  end if;

  if p_next_status = 'PUBLISHED' then
    if v_stage.status not in ('RESULTS_PUBLISHED', 'CLOSED') then
      raise exception 'PLACEMENT_FINAL_SELECTION_TERMINAL_NOT_PUBLISHED';
    end if;

    select count(*)::integer into v_pool_count
    from public.placement_selection_candidates c
    join public.placement_selection_decisions d
      on d.candidate_id = c.id
     and d.stage_id = c.stage_id
     and d.student_id = c.student_id
     and d.institution_id = c.institution_id
    where c.stage_id = v_stage.id
      and c.drive_id = v_before.drive_id
      and c.institution_id = v_inst
      and d.decision = 'PROGRESSED';

    select count(*)::integer into v_result_count
    from public.placement_final_selection_results r
    where r.final_selection_id = v_before.id
      and r.institution_id = v_inst;

    select count(*)::integer into v_missing
    from public.placement_selection_candidates c
    join public.placement_selection_decisions d
      on d.candidate_id = c.id
     and d.stage_id = c.stage_id
     and d.student_id = c.student_id
     and d.institution_id = c.institution_id
    where c.stage_id = v_stage.id
      and c.drive_id = v_before.drive_id
      and c.institution_id = v_inst
      and d.decision = 'PROGRESSED'
      and not exists (
        select 1
        from public.placement_final_selection_results r
        where r.final_selection_id = v_before.id
          and r.drive_id = v_before.drive_id
          and r.student_id = c.student_id
          and r.institution_id = v_inst
      );

    if v_pool_count = 0 then
      raise exception 'PLACEMENT_FINAL_SELECTION_EMPTY_POOL';
    end if;
    if v_missing > 0 or v_result_count <> v_pool_count then
      raise exception 'PLACEMENT_FINAL_SELECTION_INCOMPLETE_DISPOSITION';
    end if;
  end if;

  if p_next_status = 'CLOSED' then
    -- Closing is an operational lock after publication; reason optional.
    null;
  end if;

  update public.placement_final_selections
  set
    status = p_next_status,
    published_at = case
      when p_next_status = 'PUBLISHED' then now()
      else published_at
    end,
    published_by = case
      when p_next_status = 'PUBLISHED' then auth.uid()
      else published_by
    end,
    closed_at = case
      when p_next_status = 'CLOSED' then now()
      else closed_at
    end,
    closed_by = case
      when p_next_status = 'CLOSED' then auth.uid()
      else closed_by
    end,
    updated_by = auth.uid()
  where id = p_id
    and institution_id = v_inst
  returning * into v_row;

  -- Explicitly do NOT mutate placement_drives.status.

  v_action := case p_next_status
    when 'RESULTS_DRAFT' then 'PLACEMENT_FINAL_SELECTION_RESULTS_DRAFT'
    when 'PUBLISHED' then 'PLACEMENT_FINAL_SELECTION_PUBLISHED'
    when 'CLOSED' then 'PLACEMENT_FINAL_SELECTION_CLOSED'
    else 'PLACEMENT_FINAL_SELECTION_UPDATED'
  end;

  perform public.placement_final_selection_write_required_audit(
    v_action,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.upsert_placement_final_selection_result(
  p_final_selection_id uuid,
  p_student_id uuid,
  p_status text,
  p_selected_role text default null,
  p_selected_location text default null,
  p_selection_date date default null,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_header public.placement_final_selections%rowtype;
  v_candidate public.placement_selection_candidates%rowtype;
  v_before public.placement_final_selection_results%rowtype;
  v_row public.placement_final_selection_results%rowtype;
  v_role text;
  v_location text;
  v_remarks text;
  v_is_insert boolean := false;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null or p_student_id is null or p_status is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;
  if p_status not in ('SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN') then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  v_header := public.placement_final_selection_lock_header(p_final_selection_id, v_inst);
  if v_header.status not in ('DRAFT', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_FINAL_SELECTION_FROZEN';
  end if;

  v_candidate := public.placement_final_selection_assert_pool_candidate(
    v_header.drive_id,
    p_student_id,
    v_inst,
    false
  );

  v_role := nullif(btrim(coalesce(p_selected_role, '')), '');
  v_location := nullif(btrim(coalesce(p_selected_location, '')), '');
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');

  select * into v_before
  from public.placement_final_selection_results r
  where r.final_selection_id = p_final_selection_id
    and r.student_id = p_student_id
    and r.institution_id = v_inst
  for update;

  if not found then
    v_is_insert := true;
    begin
      insert into public.placement_final_selection_results (
        institution_id, final_selection_id, drive_id, student_id,
        source_stage_id, source_candidate_id, status,
        selected_role, selected_location, selection_date, remarks,
        created_by, updated_by
      ) values (
        v_inst, p_final_selection_id, v_header.drive_id, p_student_id,
        v_candidate.stage_id, v_candidate.id, p_status,
        v_role, v_location, p_selection_date, v_remarks,
        auth.uid(), auth.uid()
      )
      returning * into v_row;
    exception
      when unique_violation then
        raise exception 'PLACEMENT_FINAL_SELECTION_DUPLICATE_RESULT';
      when foreign_key_violation then
        raise exception 'PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_IN_POOL';
      when check_violation then
        raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
    end;
  else
    update public.placement_final_selection_results
    set
      status = p_status,
      source_stage_id = v_candidate.stage_id,
      source_candidate_id = v_candidate.id,
      selected_role = v_role,
      selected_location = v_location,
      selection_date = p_selection_date,
      remarks = v_remarks,
      updated_by = auth.uid()
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  end if;

  perform public.placement_final_selection_write_required_audit(
    case when v_is_insert then 'PLACEMENT_FINAL_SELECTION_RESULT_CREATED'
         else 'PLACEMENT_FINAL_SELECTION_RESULT_UPDATED'
    end,
    v_row.id,
    case when v_is_insert then null else to_jsonb(v_before) end,
    to_jsonb(v_row),
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.delete_placement_final_selection_result(
  p_result_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_row public.placement_final_selection_results%rowtype;
  v_header public.placement_final_selections%rowtype;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_result_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  select * into v_row
  from public.placement_final_selection_results r
  where r.id = p_result_id
    and r.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  v_header := public.placement_final_selection_lock_header(v_row.final_selection_id, v_inst);
  if v_header.status in ('PUBLISHED', 'CLOSED') then
    raise exception 'PLACEMENT_FINAL_SELECTION_DELETE_FORBIDDEN';
  end if;

  delete from public.placement_final_selection_results
  where id = v_row.id
    and institution_id = v_inst;

  perform public.placement_final_selection_write_required_audit(
    'PLACEMENT_FINAL_SELECTION_RESULT_DELETED',
    v_row.id,
    to_jsonb(v_row),
    null,
    null
  );

  return to_jsonb(v_row);
end;
$$;

create or replace function public.correct_placement_final_selection_result(
  p_result_id uuid,
  p_status text,
  p_reason text,
  p_selected_role text default null,
  p_selected_location text default null,
  p_selection_date date default null,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_final_selection_results%rowtype;
  v_row public.placement_final_selection_results%rowtype;
  v_header public.placement_final_selections%rowtype;
  v_reason text;
  v_role text;
  v_location text;
  v_remarks text;
begin
  v_inst := public.placement_final_selection_require_operator();
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN_CORRECT';
  end if;
  if p_result_id is null or p_status is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;
  if p_status not in ('SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN') then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_REASON_REQUIRED';
  end if;

  select * into v_before
  from public.placement_final_selection_results r
  where r.id = p_result_id
    and r.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  v_header := public.placement_final_selection_lock_header(v_before.final_selection_id, v_inst);
  if v_header.status not in ('PUBLISHED', 'CLOSED') then
    raise exception 'PLACEMENT_FINAL_SELECTION_INVALID_TRANSITION';
  end if;

  v_role := nullif(btrim(coalesce(p_selected_role, '')), '');
  v_location := nullif(btrim(coalesce(p_selected_location, '')), '');
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');

  update public.placement_final_selection_results
  set
    status = p_status,
    selected_role = v_role,
    selected_location = v_location,
    selection_date = p_selection_date,
    remarks = v_remarks,
    correction_reason = v_reason,
    corrected_at = now(),
    corrected_by = auth.uid(),
    updated_by = auth.uid()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_row;

  perform public.placement_final_selection_write_required_audit(
    case
      when v_before.status = 'WAITLISTED' and p_status in ('SELECTED', 'NOT_SELECTED')
        then 'PLACEMENT_FINAL_SELECTION_WAITLIST_CONVERTED'
      else 'PLACEMENT_FINAL_SELECTION_RESULT_CORRECTED'
    end,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );

  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff reads: pool + human identifiers (no student_profiles RLS broaden)
-- ---------------------------------------------------------------------------

create or replace function public.list_placement_final_selection_pool(
  p_final_selection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_header public.placement_final_selections%rowtype;
  v_stage public.placement_selection_stages%rowtype;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  select * into v_header
  from public.placement_final_selections fs
  where fs.id = p_final_selection_id
    and fs.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  v_stage := public.placement_final_selection_resolve_terminal_stage(v_header.drive_id, v_inst);

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        c.id as candidate_id,
        c.student_id,
        c.stage_id,
        c.drive_id,
        d.decision as p7_decision,
        sp.register_number,
        sp.full_name,
        r.id as result_id,
        r.status as result_status
      from public.placement_selection_candidates c
      join public.placement_selection_decisions d
        on d.candidate_id = c.id
       and d.stage_id = c.stage_id
       and d.student_id = c.student_id
       and d.institution_id = c.institution_id
      join public.student_profiles sp
        on sp.id = c.student_id
       and sp.institution_id = c.institution_id
      left join public.placement_final_selection_results r
        on r.final_selection_id = v_header.id
       and r.student_id = c.student_id
       and r.institution_id = c.institution_id
      where c.stage_id = v_stage.id
        and c.drive_id = v_header.drive_id
        and c.institution_id = v_inst
        and d.decision = 'PROGRESSED'
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_placement_final_selection_result_identifiers(
  p_final_selection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  if not exists (
    select 1
    from public.placement_final_selections fs
    where fs.id = p_final_selection_id
      and fs.institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        r.id as result_id,
        r.student_id,
        r.source_candidate_id as candidate_id,
        r.status,
        sp.register_number,
        sp.full_name
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.student_profiles sp
        on sp.id = r.student_id
       and sp.institution_id = r.institution_id
      where r.final_selection_id = p_final_selection_id
        and r.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Student-safe read (auth.uid → student_profiles; no p_student_id)
-- ---------------------------------------------------------------------------

create or replace function public.list_own_placement_final_selection()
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
    raise exception 'PLACEMENT_FINAL_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN';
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
    select jsonb_agg(row_to_json(x) order by x.published_at desc nulls last)
    from (
      select
        r.id,
        r.drive_id,
        r.status,
        coalesce(r.selected_role, d.job_role) as role,
        coalesce(r.selected_location, d.job_location) as location,
        r.selection_date,
        fs.status as final_selection_status,
        fs.published_at,
        d.company_id,
        c.company_name as company_name,
        d.title as drive_title,
        d.job_role as drive_job_role,
        d.job_location as drive_job_location
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.placement_drives d
        on d.id = r.drive_id
       and d.institution_id = r.institution_id
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = d.institution_id
      where r.student_id = v_student
        and r.institution_id = v_inst
        and fs.status in ('PUBLISHED', 'CLOSED')
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Execute grants
-- ---------------------------------------------------------------------------

revoke all on function public.create_or_get_placement_final_selection(uuid)
  from public, anon;
grant execute on function public.create_or_get_placement_final_selection(uuid)
  to authenticated;

revoke all on function public.transition_placement_final_selection(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_placement_final_selection(uuid, text, text, text)
  to authenticated;

revoke all on function public.upsert_placement_final_selection_result(uuid, uuid, text, text, text, date, text)
  from public, anon;
grant execute on function public.upsert_placement_final_selection_result(uuid, uuid, text, text, text, date, text)
  to authenticated;

revoke all on function public.delete_placement_final_selection_result(uuid)
  from public, anon;
grant execute on function public.delete_placement_final_selection_result(uuid)
  to authenticated;

revoke all on function public.correct_placement_final_selection_result(uuid, text, text, text, text, date, text)
  from public, anon;
grant execute on function public.correct_placement_final_selection_result(uuid, text, text, text, text, date, text)
  to authenticated;

revoke all on function public.list_placement_final_selection_pool(uuid)
  from public, anon;
grant execute on function public.list_placement_final_selection_pool(uuid)
  to authenticated;

revoke all on function public.list_placement_final_selection_result_identifiers(uuid)
  from public, anon;
grant execute on function public.list_placement_final_selection_result_identifiers(uuid)
  to authenticated;

revoke all on function public.list_own_placement_final_selection()
  from public, anon;
grant execute on function public.list_own_placement_final_selection()
  to authenticated;
