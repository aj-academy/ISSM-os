-- Weekly timetable draft batch.
-- Prepared locally and not applied by the scheduling editor change.
-- One function call is one transaction: any exception rolls back every insert.

create or replace function public.save_timetable_draft_batch(
  p_section_id uuid,
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_institution uuid;
  v_change jsonb;
  v_assignment public.faculty_assignments%rowtype;
  v_ids uuid[] := '{}';
  v_faculty_ids uuid[] := '{}';
  v_entry public.timetable_entries%rowtype;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if p_section_id is null or jsonb_typeof(p_changes) <> 'array' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    v_count := v_count + 1;
  end loop;
  if v_count < 1 or v_count > 40 then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    select * into v_assignment
    from public.faculty_assignments
    where id = (v_change->>'facultyAssignmentId')::uuid
      and institution_id = v_institution;
    if not found
      or v_assignment.status <> 'ACTIVE'
      or v_assignment.section_id <> p_section_id
      or v_assignment.subject_id is null then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
    v_faculty_ids := array_append(v_faculty_ids, v_assignment.faculty_profile_id);
    v_ids := array_append(v_ids, v_assignment.id);
  end loop;

  perform public.timetable_assert_manager_for_assignments(v_ids);

  perform e.id
  from public.timetable_entries e
  join public.faculty_assignments a on a.id = e.faculty_assignment_id
  where e.institution_id = v_institution
    and e.status in ('DRAFT', 'PUBLISHED')
    and (a.section_id = p_section_id or a.faculty_profile_id = any(v_faculty_ids))
  for update;

  -- Conflicts inside the unsaved batch.
  if exists (
    select 1
    from jsonb_array_elements(p_changes) left_change
    join jsonb_array_elements(p_changes) right_change
      on left_change->>'clientKey' < right_change->>'clientKey'
    where (left_change->>'dayOfWeek')::smallint = (right_change->>'dayOfWeek')::smallint
      and public.timetable_times_overlap(
        (left_change->>'startTime')::time,
        (left_change->>'endTime')::time,
        (right_change->>'startTime')::time,
        (right_change->>'endTime')::time
      )
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT';
  end if;

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    if public.timetable_core_publish_conflict(
      null,
      (v_change->>'facultyAssignmentId')::uuid,
      'WEEKLY',
      (v_change->>'dayOfWeek')::smallint,
      null,
      (v_change->>'effectiveFrom')::date,
      null,
      (v_change->>'startTime')::time,
      (v_change->>'endTime')::time,
      null
    ) then
      raise exception 'TIMETABLE_PUBLISHED_PROTECTED';
    end if;

    if exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      join public.faculty_assignments proposed
        on proposed.id = (v_change->>'facultyAssignmentId')::uuid
      where e.institution_id = v_institution
        and e.status = 'DRAFT'
        and (a.section_id = p_section_id or a.faculty_profile_id = proposed.faculty_profile_id)
        and public.timetable_times_overlap(
          (v_change->>'startTime')::time,
          (v_change->>'endTime')::time,
          e.start_time,
          e.end_time
        )
        and (
          (
            e.schedule_type = 'WEEKLY'
            and e.day_of_week = (v_change->>'dayOfWeek')::smallint
            and (v_change->>'effectiveFrom')::date <= coalesce(e.effective_to, (v_change->>'effectiveFrom')::date)
            and e.effective_from <= coalesce(e.effective_from, (v_change->>'effectiveFrom')::date)
          )
          or (
            e.schedule_type = 'ONE_OFF'
            and extract(isodow from e.specific_date)::smallint = (v_change->>'dayOfWeek')::smallint
            and e.specific_date >= (v_change->>'effectiveFrom')::date
          )
        )
    ) then
      raise exception 'TIMETABLE_SLOT_CONFLICT';
    end if;
  end loop;

  for v_change in select value from jsonb_array_elements(p_changes)
  loop
    insert into public.timetable_entries (
      institution_id,
      faculty_assignment_id,
      schedule_type,
      day_of_week,
      effective_from,
      start_time,
      end_time,
      status,
      version,
      created_by,
      updated_by
    )
    values (
      v_institution,
      (v_change->>'facultyAssignmentId')::uuid,
      'WEEKLY',
      (v_change->>'dayOfWeek')::smallint,
      (v_change->>'effectiveFrom')::date,
      (v_change->>'startTime')::time,
      (v_change->>'endTime')::time,
      'DRAFT',
      1,
      auth.uid(),
      auth.uid()
    )
    returning * into v_entry;

    perform public.timetable_write_required_audit(
      'TIMETABLE_CREATED',
      'TIMETABLE_ENTRY',
      v_entry.id,
      null,
      jsonb_build_object('status', 'DRAFT', 'faculty_assignment_id', v_entry.faculty_assignment_id),
      'Weekly draft batch'
    );
  end loop;

  return jsonb_build_object('saved', v_count);
end;
$$;

revoke all on function public.save_timetable_draft_batch(uuid, jsonb) from public, anon;
grant execute on function public.save_timetable_draft_batch(uuid, jsonb) to authenticated;

comment on function public.save_timetable_draft_batch(uuid, jsonb) is
  'Inserts weekly timetable drafts in one transaction. A conflict or published-slot clash raises and rolls every insert back. Does not update published rows.';
