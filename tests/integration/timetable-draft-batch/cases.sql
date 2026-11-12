-- Runs against the disposable lab database only.
\set ON_ERROR_STOP on

grant execute on function public.save_timetable_draft_batch(uuid, jsonb) to lab_caller;

select set_config('issm.role', 'admin', false);
select set_config('issm.uid', '60000000-0000-4000-8000-000000000001', false);
select set_config('issm.active', 'on', false);
select set_config('issm.institution', '10000000-0000-4000-8000-000000000001', false);
select set_config('issm.campus', '20000000-0000-4000-8000-000000000001', false);
select set_config('issm.scope_section', '30000000-0000-4000-8000-000000000001', false);

set role lab_caller;

-- Row level security blocks a direct insert. The definer function is the only write path.
do $$
begin
  insert into public.timetable_entries (
    institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from,
    start_time, end_time, status, version, created_by, updated_by
  ) values (
    '10000000-0000-4000-8000-000000000001',
    '50000000-0000-4000-8000-000000000001',
    'WEEKLY', 2, '2026-11-16', '08:00', '08:45', 'DRAFT', 1,
    '60000000-0000-4000-8000-000000000001',
    '60000000-0000-4000-8000-000000000001'
  );
  raise exception 'direct insert should have been rejected by row level security';
exception
  when insufficient_privilege or check_violation then
    null;
  when others then
    if sqlerrm not ilike '%row-level security%' and sqlerrm not ilike '%permission denied%' then
      raise;
    end if;
end $$;

-- Two periods commit together.
select public.save_timetable_draft_batch(
  '30000000-0000-4000-8000-000000000001',
  '[
    {"clientKey":"1-10:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":1,"effectiveFrom":"2026-11-16","startTime":"10:00","endTime":"10:45"},
    {"clientKey":"2-10:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000002","dayOfWeek":2,"effectiveFrom":"2026-11-16","startTime":"10:00","endTime":"10:45"}
  ]'::jsonb
);

do $$
declare
  v_new integer;
  v_published text;
  v_students integer;
begin
  select public.lab_entry_count() into v_new;
  if v_new <> 4 then
    raise exception 'expected 4 timetable rows after two drafts, found %', v_new;
  end if;
  select public.lab_status('90000000-0000-4000-8000-000000000001') into v_published;
  if v_published <> 'PUBLISHED' then
    raise exception 'published row changed';
  end if;
  select public.lab_student_count() into v_students;
  if v_students <> 1 then
    raise exception 'synthetic student row changed';
  end if;
end $$;

-- Repeating the same batch must not insert duplicates.
do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[
      {"clientKey":"1-10:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":1,"effectiveFrom":"2026-11-16","startTime":"10:00","endTime":"10:45"},
      {"clientKey":"2-10:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000002","dayOfWeek":2,"effectiveFrom":"2026-11-16","startTime":"10:00","endTime":"10:45"}
    ]'::jsonb
  );
  raise exception 'repeat should conflict';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_SLOT_CONFLICT%' then
      raise;
    end if;
end $$;

-- A published slot in the same batch rolls back the valid sibling.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select public.lab_entry_count() into v_before;
  begin
    perform public.save_timetable_draft_batch(
      '30000000-0000-4000-8000-000000000001',
      '[
        {"clientKey":"3-12:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":3,"effectiveFrom":"2026-11-16","startTime":"12:00","endTime":"12:45"},
        {"clientKey":"1-09:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":1,"effectiveFrom":"2026-11-16","startTime":"09:00","endTime":"09:45"}
      ]'::jsonb
    );
    raise exception 'published clash should fail';
  exception
    when others then
      if sqlerrm not like '%TIMETABLE_PUBLISHED_PROTECTED%' then
        raise;
      end if;
  end;
  select public.lab_entry_count() into v_after;
  if v_before <> v_after then
    raise exception 'rollback failed: % before, % after', v_before, v_after;
  end if;
end $$;

-- Duplicate periods inside one payload roll back.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select public.lab_entry_count() into v_before;
  begin
    perform public.save_timetable_draft_batch(
      '30000000-0000-4000-8000-000000000001',
      '[
        {"clientKey":"4-13:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":4,"effectiveFrom":"2026-11-16","startTime":"13:00","endTime":"13:45"},
        {"clientKey":"4-13:00-b","facultyAssignmentId":"50000000-0000-4000-8000-000000000002","dayOfWeek":4,"effectiveFrom":"2026-11-16","startTime":"13:00","endTime":"13:45"}
      ]'::jsonb
    );
    raise exception 'duplicate should fail';
  exception
    when others then
      if sqlerrm not like '%TIMETABLE_SLOT_CONFLICT%' then
        raise;
      end if;
  end;
  select public.lab_entry_count() into v_after;
  if v_before <> v_after then
    raise exception 'duplicate rollback failed';
  end if;
end $$;

-- Identical client keys still count as two periods and roll back.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select public.lab_entry_count() into v_before;
  begin
    perform public.save_timetable_draft_batch(
      '30000000-0000-4000-8000-000000000001',
      '[
        {"clientKey":"same","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":6,"effectiveFrom":"2026-11-16","startTime":"08:00","endTime":"08:45"},
        {"clientKey":"same","facultyAssignmentId":"50000000-0000-4000-8000-000000000002","dayOfWeek":6,"effectiveFrom":"2026-11-16","startTime":"08:00","endTime":"08:45"}
      ]'::jsonb
    );
    raise exception 'same client key should conflict';
  exception
    when others then
      if sqlerrm not like '%TIMETABLE_SLOT_CONFLICT%' then
        raise;
      end if;
  end;
  select public.lab_entry_count() into v_after;
  if v_before <> v_after then
    raise exception 'same client key wrote rows';
  end if;
end $$;

-- A non-uuid assignment id is a cast failure and writes nothing.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select public.lab_entry_count() into v_before;
  begin
    perform public.save_timetable_draft_batch(
      '30000000-0000-4000-8000-000000000001',
      '[{"clientKey":"inject","facultyAssignmentId":"50000000-0000-4000-8000-000000000001; drop table public.timetable_entries;--","dayOfWeek":5,"effectiveFrom":"2026-11-16","startTime":"16:00","endTime":"16:45"}]'::jsonb
    );
    raise exception 'injection should fail';
  exception
    when others then
      if sqlerrm like '%injection should fail%' then
        raise;
      end if;
  end;
  select public.lab_entry_count() into v_after;
  if v_before <> v_after or v_after < 1 then
    raise exception 'injection changed timetable rows';
  end if;
end $$;

-- Ended allocation is rejected.
do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"5-08:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000004","dayOfWeek":5,"effectiveFrom":"2026-11-16","startTime":"08:00","endTime":"08:45"}]'::jsonb
  );
  raise exception 'ended assignment should fail';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_VALIDATION%' then
      raise;
    end if;
end $$;

-- Faculty already drafted in another section is rejected.
do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"1-11:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":1,"effectiveFrom":"2026-11-16","startTime":"11:00","endTime":"11:45"}]'::jsonb
  );
  raise exception 'cross-section faculty clash should fail';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_SLOT_CONFLICT%' then
      raise;
    end if;
end $$;

-- Another institution's assignment cannot be written.
do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000003',
    '[{"clientKey":"1-14:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000005","dayOfWeek":1,"effectiveFrom":"2026-11-16","startTime":"14:00","endTime":"14:45"}]'::jsonb
  );
  raise exception 'cross-tenant write should fail';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_VALIDATION%' and sqlerrm not like '%TIMETABLE_FORBIDDEN%' then
      raise;
    end if;
end $$;

-- Empty payload writes nothing.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select public.lab_entry_count() into v_before;
  begin
    perform public.save_timetable_draft_batch('30000000-0000-4000-8000-000000000001', '[]'::jsonb);
    raise exception 'empty batch should fail';
  exception
    when others then
      if sqlerrm not like '%TIMETABLE_VALIDATION%' then
        raise;
      end if;
  end;
  select public.lab_entry_count() into v_after;
  if v_before <> v_after then
    raise exception 'empty batch wrote rows';
  end if;
end $$;

reset role;
select set_config('issm.role', 'faculty', false);
select set_config('issm.uid', '60000000-0000-4000-8000-000000000002', false);
set role lab_caller;

do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"3-15:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":3,"effectiveFrom":"2026-11-16","startTime":"15:00","endTime":"15:45"}]'::jsonb
  );
  raise exception 'faculty should be denied';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_FORBIDDEN%' then
      raise;
    end if;
end $$;

reset role;
select set_config('issm.role', 'coordinator', false);
select set_config('issm.uid', '60000000-0000-4000-8000-000000000003', false);
select set_config('issm.scope_section', '30000000-0000-4000-8000-000000000002', false);
set role lab_caller;

do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"3-15:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":3,"effectiveFrom":"2026-11-16","startTime":"15:00","endTime":"15:45"}]'::jsonb
  );
  raise exception 'out-of-scope coordinator should be denied';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_FORBIDDEN%' then
      raise;
    end if;
end $$;

reset role;
select set_config('issm.scope_section', '30000000-0000-4000-8000-000000000001', false);
set role lab_caller;

select public.save_timetable_draft_batch(
  '30000000-0000-4000-8000-000000000001',
  '[{"clientKey":"3-15:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":3,"effectiveFrom":"2026-11-16","startTime":"15:00","endTime":"15:45"}]'::jsonb
);

reset role;
select set_config('issm.role', 'admin', false);
select set_config('issm.campus', '20000000-0000-4000-8000-000000000002', false);
set role lab_caller;

do $$
begin
  perform public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"4-15:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":4,"effectiveFrom":"2026-11-16","startTime":"15:00","endTime":"15:45"}]'::jsonb
  );
  raise exception 'wrong campus admin should be denied';
exception
  when others then
    if sqlerrm not like '%TIMETABLE_FORBIDDEN%' then
      raise;
    end if;
end $$;

reset role;
select 'LAB_CASES_OK' as result;
