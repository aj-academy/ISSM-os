-- Final Result is the company's explicit decision for a drive journey student.
-- Source round columns stay for historical rows and become optional.
-- Existing result rows are not updated, deleted, or duplicated.

alter table public.placement_final_selection_results
  alter column source_stage_id drop not null,
  alter column source_candidate_id drop not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'placement_final_selection_results_source_pair_check'
      and conrelid = 'public.placement_final_selection_results'::regclass
  ) then
    alter table public.placement_final_selection_results
      add constraint placement_final_selection_results_source_pair_check
      check (
        (source_stage_id is null and source_candidate_id is null)
        or (source_stage_id is not null and source_candidate_id is not null)
      );
  end if;
end $$;

create or replace function public.placement_final_selection_assert_present_student(
  p_drive_id uuid,
  p_student_id uuid,
  p_institution_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_identity uuid;
begin
  if p_drive_id is null or p_student_id is null or p_institution_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  if not exists (
    select 1
    from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = p_institution_id
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  v_identity := public.resolve_placement_journey_identity(p_institution_id, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_IN_POOL';
  end if;

  if not exists (
    select 1
    from public.placement_drive_attendance a
    where a.drive_id = p_drive_id
      and a.institution_id = p_institution_id
      and a.student_id = v_identity
      and a.status = 'PRESENT'
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_PRESENT';
  end if;

  return v_identity;
end;
$$;

revoke all on function public.placement_final_selection_assert_present_student(uuid, uuid, uuid)
  from public, anon, authenticated;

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
  v_result_count integer;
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

  if p_next_status = 'PUBLISHED' then
    select count(*)::integer into v_result_count
    from public.placement_final_selection_results r
    where r.final_selection_id = v_before.id
      and r.institution_id = v_inst;

    if v_result_count = 0 then
      raise exception 'PLACEMENT_FINAL_SELECTION_EMPTY_POOL';
    end if;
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
  v_identity uuid;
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

  v_identity := public.placement_final_selection_assert_present_student(
    v_header.drive_id,
    p_student_id,
    v_inst
  );

  v_role := nullif(btrim(coalesce(p_selected_role, '')), '');
  v_location := nullif(btrim(coalesce(p_selected_location, '')), '');
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');

  select * into v_before
  from public.placement_final_selection_results r
  where r.final_selection_id = p_final_selection_id
    and r.student_id = v_identity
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
        v_inst, p_final_selection_id, v_header.drive_id, v_identity,
        null, null, p_status,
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

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number, x.full_name)
    from (
      select
        a.student_id as candidate_id,
        a.student_id,
        null::uuid as stage_id,
        a.drive_id,
        latest.decision as p7_decision,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name,
        r.id as result_id,
        r.status as result_status,
        a.status as attendance_status,
        latest.display_name as latest_round_name,
        latest.decision as latest_round_decision,
        q.campus,
        q.specialization
      from public.placement_drive_attendance a
      join public.placement_student_identities i
        on i.id = a.student_id
       and i.institution_id = a.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      left join lateral (
        select qq.full_name, qq.campus, qq.specialization
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      left join lateral (
        select s.display_name, d.decision
        from public.placement_selection_candidates c
        join public.placement_selection_stages s
          on s.id = c.stage_id
         and s.institution_id = c.institution_id
        left join public.placement_selection_decisions d
          on d.candidate_id = c.id
         and d.stage_id = c.stage_id
         and d.student_id = c.student_id
         and d.institution_id = c.institution_id
        where c.drive_id = a.drive_id
          and c.student_id = a.student_id
          and c.institution_id = a.institution_id
          and s.status <> 'CANCELLED'
        order by s.sequence_no desc
        limit 1
      ) latest on true
      left join public.placement_final_selection_results r
        on r.final_selection_id = v_header.id
       and r.student_id = a.student_id
       and r.institution_id = a.institution_id
      where a.drive_id = v_header.drive_id
        and a.institution_id = v_inst
        and a.status = 'PRESENT'
    ) x
  ), '[]'::jsonb);
end;
$$;
