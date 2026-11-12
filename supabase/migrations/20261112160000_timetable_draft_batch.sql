-- Weekly timetable draft batch.
-- Adds a function only. Existing timetable rows are not rewritten.
-- One call is one transaction: any exception rolls every insert back.
-- SECURITY DEFINER bypasses row level security, so institution, campus,
-- and role checks are enforced inside the function.

create or replace function public.save_timetable_draft_batch(
  p_section_id uuid,
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_institution uuid;
  v_change jsonb;
  v_assignment public.faculty_assignments%rowtype;
  v_ids uuid[] := '{}';
  v_faculty_ids uuid[] := '{}';
  v_entry public.timetable_entries%rowtype;
  v_faculty_id uuid;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if p_section_id is null or pg_catalog.jsonb_typeof(p_changes) <> 'array' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
  loop
    v_count := v_count + 1;
  end loop;
  if v_count < 1 or v_count > 40 then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
  loop
    if (v_change->>'endTime')::time <= (v_change->>'startTime')::time
      or (v_change->>'dayOfWeek')::smallint < 1
      or (v_change->>'dayOfWeek')::smallint > 7 then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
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
    v_faculty_ids := pg_catalog.array_append(v_faculty_ids, v_assignment.faculty_profile_id);
    v_ids := pg_catalog.array_append(v_ids, v_assignment.id);
  end loop;

  -- Same writers as timetable_entries INSERT policy: campus-scoped Academics
  -- Admin, or an in-scope Faculty Coordinator. Faculty and other roles stop here.
  if public.is_academic_admin() then
    if not public.academic_enrolment_section_campus_visible(p_section_id) then
      raise exception 'TIMETABLE_FORBIDDEN';
    end if;
  elsif public.is_faculty_coordinator() then
    if exists (
      select 1
      from pg_catalog.unnest(v_ids) as aid(id)
      join public.faculty_assignments assignment on assignment.id = aid.id
      where assignment.institution_id is distinct from v_institution
        or not public.coordinator_has_scope(
          assignment.programme_id,
          assignment.batch_id,
          assignment.semester_id,
          assignment.section_id
        )
    ) then
      raise exception 'TIMETABLE_FORBIDDEN';
    end if;
  else
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  -- Section lock, then faculty locks in id order, so concurrent batches wait
  -- instead of deadlocking or inserting the same period twice.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_institution::text || ':section:' || p_section_id::text, 0)
  );
  for v_faculty_id in
    select distinct faculty_id
    from pg_catalog.unnest(v_faculty_ids) as faculty_id
    order by faculty_id
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_institution::text || ':faculty:' || v_faculty_id::text, 0)
    );
  end loop;

  perform entry.id
  from public.timetable_entries entry
  join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
  where entry.institution_id = v_institution
    and entry.status in ('DRAFT', 'PUBLISHED')
    and (
      assignment.section_id = p_section_id
      or assignment.faculty_profile_id = any (v_faculty_ids)
    )
  order by entry.id
  for update;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_changes) with ordinality as left_change(value, ordinal)
    join pg_catalog.jsonb_array_elements(p_changes) with ordinality as right_change(value, ordinal)
      on left_change.ordinal < right_change.ordinal
    where (left_change.value->>'dayOfWeek')::smallint = (right_change.value->>'dayOfWeek')::smallint
      and public.timetable_times_overlap(
        (left_change.value->>'startTime')::time,
        (left_change.value->>'endTime')::time,
        (right_change.value->>'startTime')::time,
        (right_change.value->>'endTime')::time
      )
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT';
  end if;

  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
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
      from public.timetable_entries entry
      join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
      join public.faculty_assignments proposed
        on proposed.id = (v_change->>'facultyAssignmentId')::uuid
      where entry.institution_id = v_institution
        and entry.status = 'DRAFT'
        and (
          assignment.section_id = p_section_id
          or assignment.faculty_profile_id = proposed.faculty_profile_id
        )
        and public.timetable_times_overlap(
          (v_change->>'startTime')::time,
          (v_change->>'endTime')::time,
          entry.start_time,
          entry.end_time
        )
        and (
          (
            entry.schedule_type = 'WEEKLY'
            and entry.day_of_week = (v_change->>'dayOfWeek')::smallint
            and (v_change->>'effectiveFrom')::date <= coalesce(entry.effective_to, (v_change->>'effectiveFrom')::date)
            and entry.effective_from <= coalesce(null::date, entry.effective_from)
          )
          or (
            entry.schedule_type = 'ONE_OFF'
            and pg_catalog.date_part('isodow', entry.specific_date)::smallint = (v_change->>'dayOfWeek')::smallint
            and entry.specific_date >= (v_change->>'effectiveFrom')::date
          )
        )
    ) then
      raise exception 'TIMETABLE_SLOT_CONFLICT';
    end if;
  end loop;

  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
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
      pg_catalog.jsonb_build_object('status', 'DRAFT', 'faculty_assignment_id', v_entry.faculty_assignment_id),
      'Weekly draft batch'
    );
  end loop;

  return pg_catalog.jsonb_build_object('saved', v_count);
end;
$$;

revoke all on function public.save_timetable_draft_batch(uuid, jsonb) from public, anon;
grant execute on function public.save_timetable_draft_batch(uuid, jsonb) to authenticated;

comment on function public.save_timetable_draft_batch(uuid, jsonb) is
  'Inserts weekly timetable drafts in one transaction. Conflicts and published slots roll every insert back. Does not update published rows.';
