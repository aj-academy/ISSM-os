-- ISSM College OS
-- Phase 8A — Atomic timetable write + notification fan-out
-- Does not modify Phase 2–8 migrations.
-- Does not send email. Does not create WhatsApp tables.

-- ---------------------------------------------------------------------------
-- Idempotency of communication-required timetable operations
-- ---------------------------------------------------------------------------
create table public.notification_operations (
  operation_key text primary key,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  actor_user_id uuid not null references public.users (id) on delete restrict,
  action text not null,
  source_entity_id uuid not null,
  event_id uuid references public.notification_events (id) on delete restrict,
  result jsonb not null,
  created_at timestamptz not null default now()
);

create index notification_operations_source_idx
  on public.notification_operations (action, source_entity_id);

revoke all on table public.notification_operations from public, anon, authenticated;
alter table public.notification_operations enable row level security;
alter table public.notification_operations force row level security;

-- ---------------------------------------------------------------------------
-- Shared helpers (SECURITY DEFINER, not granted to authenticated)
-- ---------------------------------------------------------------------------
create or replace function public.timetable_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_super_admin() then 'SUPER_ADMIN'
    else 'FACULTY_COORDINATOR'
  end
$$;

revoke all on function public.timetable_actor_role() from public, anon, authenticated;

create or replace function public.timetable_write_required_audit(
  p_action text,
  p_entity_type text,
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
    public.timetable_actor_role(),
    p_action,
    p_entity_type,
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.timetable_write_required_audit(text, text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.timetable_write_required_audit(text, text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Internal audit insert. Mandatory. Failure rolls back the caller transaction. EXECUTE revoked from authenticated.';

create or replace function public.timetable_assert_manager_for_assignments(p_assignment_ids uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if not public.notification_caller_can_manage_assignments(p_assignment_ids) then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
end;
$$;

revoke all on function public.timetable_assert_manager_for_assignments(uuid[]) from public, anon, authenticated;

create or replace function public.timetable_times_overlap(a_start time, a_end time, b_start time, b_end time)
returns boolean
language sql
immutable
as $$
  select a_start < b_end and b_start < a_end
$$;

create or replace function public.timetable_core_publish_conflict(
  p_entry_id uuid,
  p_assignment_id uuid,
  p_schedule_type text,
  p_day_of_week smallint,
  p_specific_date date,
  p_effective_from date,
  p_effective_to date,
  p_start_time time,
  p_end_time time,
  p_room text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_faculty uuid;
  v_section uuid;
  v_institution uuid;
begin
  v_institution := public.current_app_user_institution_id();
  select a.faculty_profile_id, a.section_id
    into v_faculty, v_section
  from public.faculty_assignments a
  where a.id = p_assignment_id
    and a.institution_id = v_institution;
  if v_faculty is null then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  return exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = v_institution
      and e.status = 'PUBLISHED'
      and e.id is distinct from p_entry_id
      and (
        a.faculty_profile_id = v_faculty
        or a.section_id = v_section
        or (
          p_room is not null and btrim(p_room) <> ''
          and e.room is not null and btrim(e.room) <> ''
          and lower(btrim(e.room)) = lower(btrim(p_room))
        )
      )
      and public.timetable_times_overlap(p_start_time, p_end_time, e.start_time, e.end_time)
      and (
        (
          p_schedule_type = 'WEEKLY' and e.schedule_type = 'WEEKLY'
          and p_day_of_week is not distinct from e.day_of_week
          and p_effective_from <= coalesce(e.effective_to, p_effective_from)
          and e.effective_from <= coalesce(p_effective_to, e.effective_from)
        )
        or (
          p_schedule_type = 'ONE_OFF' and e.schedule_type = 'ONE_OFF'
          and p_specific_date is not distinct from e.specific_date
        )
        or (
          p_schedule_type = 'ONE_OFF' and e.schedule_type = 'WEEKLY'
          and extract(isodow from p_specific_date)::smallint = e.day_of_week
          and p_specific_date >= e.effective_from
          and (e.effective_to is null or p_specific_date <= e.effective_to)
        )
        or (
          p_schedule_type = 'WEEKLY' and e.schedule_type = 'ONE_OFF'
          and extract(isodow from e.specific_date)::smallint = p_day_of_week
          and e.specific_date >= p_effective_from
          and (p_effective_to is null or e.specific_date <= p_effective_to)
        )
      )
  );
end;
$$;

revoke all on function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
  from public, anon, authenticated;

create or replace function public.timetable_notification_copy(
  p_event_key text,
  p_subject text,
  p_section text,
  p_date date,
  p_start time,
  p_end time,
  p_room text,
  p_removed boolean
)
returns table (title text, body_text text)
language plpgsql
immutable
as $$
declare
  v_when text := '';
begin
  if p_date is not null then
    v_when := ' on ' || p_date::text;
    if p_start is not null and p_end is not null then
      v_when := v_when || ' ' || to_char(p_start, 'HH24:MI') || '–' || to_char(p_end, 'HH24:MI');
    end if;
  end if;
  if p_removed then
    title := 'A class has been removed from your timetable';
    body_text := p_subject || ' · ' || p_section || ' is no longer on your upcoming schedule.';
    return next;
    return;
  end if;
  if p_event_key = 'TIMETABLE_CANCELLED' then
    title := 'A class has been cancelled';
    body_text := p_subject || v_when || ' is cancelled.';
  elsif p_event_key = 'TIMETABLE_RESCHEDULED' then
    title := 'A class has been rescheduled';
    body_text := p_subject || ' now meets' || v_when || coalesce(' in ' || p_room, '') || '.';
  elsif p_event_key = 'TIMETABLE_CREATED' then
    title := 'A class has been added to your timetable';
    body_text := p_subject || ' · ' || p_section || v_when || coalesce(' · ' || p_room, '') || '.';
  else
    title := 'Your timetable has been updated';
    body_text := p_subject || ' · ' || p_section || v_when || ' has changed.';
  end if;
  return next;
end;
$$;

revoke all on function public.timetable_notification_copy(text, text, text, date, time, time, text, boolean)
  from public, anon, authenticated;
revoke all on function public.timetable_times_overlap(time, time, time, time)
  from public, anon, authenticated;

create or replace function public.timetable_atomic_result(
  p_event_id uuid,
  p_replayed boolean,
  p_entry jsonb,
  p_exception jsonb
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'eventId', p_event_id,
    'replayed', p_replayed,
    'recipientCount', coalesce((select recipient_count from public.notification_events where id = p_event_id), 0),
    'entry', p_entry,
    'exception', p_exception
  )
$$;

revoke all on function public.timetable_atomic_result(uuid, boolean, jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- publish_timetable_with_notifications
-- ---------------------------------------------------------------------------
create or replace function public.publish_timetable_with_notifications(
  p_entry_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_existing jsonb;
  v_entry public.timetable_entries%rowtype;
  v_event_id uuid;
  v_subject text;
  v_section text;
  v_copy record;
  v_week date;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if p_entry_id is null or p_expected_version is null then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  v_key := 'TIMETABLE_PUBLISH:' || p_entry_id::text || ':' || p_expected_version::text;
  select result into v_existing from public.notification_operations where operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_entry
  from public.timetable_entries
  where id = p_entry_id
    and institution_id = public.current_app_user_institution_id();
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if v_entry.status <> 'DRAFT' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  if v_entry.version <> p_expected_version then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  perform public.timetable_assert_manager_for_assignments(array[v_entry.faculty_assignment_id]);
  if not public.timetable_faculty_is_active_for_assignment(v_entry.faculty_assignment_id) then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  if public.timetable_core_publish_conflict(
    v_entry.id, v_entry.faculty_assignment_id, v_entry.schedule_type, v_entry.day_of_week,
    v_entry.specific_date, v_entry.effective_from, v_entry.effective_to,
    v_entry.start_time, v_entry.end_time, v_entry.room
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT';
  end if;

  update public.timetable_entries
     set status = 'PUBLISHED',
         published_at = coalesce(published_at, now()),
         published_by = coalesce(published_by, auth.uid()),
         version = version + 1,
         updated_by = auth.uid()
   where id = p_entry_id
     and version = p_expected_version
     and institution_id = public.current_app_user_institution_id()
  returning * into v_entry;
  if not found then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  perform public.timetable_write_required_audit(
    'TIMETABLE_PUBLISHED', 'TIMETABLE_ENTRY', v_entry.id,
    jsonb_build_object('status', 'DRAFT', 'version', p_expected_version),
    jsonb_build_object('status', 'PUBLISHED', 'version', v_entry.version),
    null
  );

  select sub.name, sec.name
    into v_subject, v_section
  from public.faculty_assignments a
  join public.subjects sub on sub.id = a.subject_id
  join public.sections sec on sec.id = a.section_id
  where a.id = v_entry.faculty_assignment_id;
  v_subject := coalesce(v_subject, 'Class');
  v_section := coalesce(v_section, 'Section');
  v_week := coalesce(v_entry.specific_date, v_entry.effective_from);
  select * into v_copy from public.timetable_notification_copy(
    'TIMETABLE_CREATED', v_subject, v_section, v_week, v_entry.start_time, v_entry.end_time, v_entry.room, false
  );

  v_event_id := public.record_notification_event_fanout(
    'TIMETABLE_CREATED',
    'TIMETABLE_ENTRY',
    v_entry.id,
    array[v_entry.faculty_assignment_id],
    v_copy.title,
    v_copy.body_text,
    '/student/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    '/faculty/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    'NORMAL',
    'timetable.created.v1',
    jsonb_build_object(
      'subjectName', v_subject,
      'sectionName', v_section,
      'date', v_week,
      'startTime', v_entry.start_time,
      'endTime', v_entry.end_time,
      'room', v_entry.room
    )
  );

  perform public.timetable_write_required_audit(
    'NOTIFICATION_EVENT_CREATED', 'NOTIFICATION_EVENT', v_event_id,
    null,
    jsonb_build_object('eventKey', 'TIMETABLE_CREATED', 'sourceEntityId', v_entry.id),
    null
  );

  insert into public.notification_operations (
    operation_key, institution_id, actor_user_id, action, source_entity_id, event_id, result
  ) values (
    v_key,
    public.current_app_user_institution_id(),
    auth.uid(),
    'TIMETABLE_PUBLISH',
    v_entry.id,
    v_event_id,
    public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null)
  );

  return public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null);
end;
$$;

revoke all on function public.publish_timetable_with_notifications(uuid, integer) from public, anon;
grant execute on function public.publish_timetable_with_notifications(uuid, integer) to authenticated;

comment on function public.publish_timetable_with_notifications(uuid, integer) is
  'SECURITY DEFINER. One transaction: publish draft, audit, resolve recipients internally, inbox, optional email queue. No recipient_user_ids parameter. No Resend call.';

-- ---------------------------------------------------------------------------
-- update_published_timetable_with_notifications
-- ---------------------------------------------------------------------------
create or replace function public.update_published_timetable_with_notifications(
  p_entry_id uuid,
  p_expected_version integer,
  p_faculty_assignment_id uuid,
  p_schedule_type text,
  p_day_of_week smallint,
  p_specific_date date,
  p_effective_from date,
  p_effective_to date,
  p_start_time time,
  p_end_time time,
  p_room text,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_existing jsonb;
  v_before public.timetable_entries%rowtype;
  v_entry public.timetable_entries%rowtype;
  v_old uuid;
  v_event_id uuid;
  v_subject text;
  v_section text;
  v_copy record;
  v_week date;
  v_assign public.faculty_assignments%rowtype;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  v_key := 'TIMETABLE_UPDATE_PUBLISHED:' || p_entry_id::text || ':' || p_expected_version::text;
  select result into v_existing from public.notification_operations where operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_before
  from public.timetable_entries
  where id = p_entry_id
    and institution_id = public.current_app_user_institution_id();
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if v_before.status <> 'PUBLISHED' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  if v_before.version <> p_expected_version then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  v_old := v_before.faculty_assignment_id;
  perform public.timetable_assert_manager_for_assignments(
    case when v_old = p_faculty_assignment_id
      then array[p_faculty_assignment_id]
      else array[v_old, p_faculty_assignment_id]
    end
  );

  select * into v_assign
  from public.faculty_assignments
  where id = p_faculty_assignment_id
    and institution_id = public.current_app_user_institution_id();
  if not found or v_assign.status <> 'ACTIVE' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  if p_schedule_type = 'ONE_OFF' then
    if p_specific_date is null
       or p_specific_date < v_assign.effective_from
       or (v_assign.effective_to is not null and p_specific_date > v_assign.effective_to) then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
  else
    if p_effective_from is null or p_effective_from < v_assign.effective_from then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
    if v_assign.effective_to is not null
       and (p_effective_to is null or p_effective_to > v_assign.effective_to) then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
  end if;

  if public.timetable_core_publish_conflict(
    p_entry_id, p_faculty_assignment_id, p_schedule_type, p_day_of_week,
    p_specific_date, p_effective_from, p_effective_to, p_start_time, p_end_time, p_room
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT';
  end if;

  update public.timetable_entries
     set faculty_assignment_id = p_faculty_assignment_id,
         schedule_type = p_schedule_type,
         day_of_week = case when p_schedule_type = 'WEEKLY' then p_day_of_week else null end,
         specific_date = case when p_schedule_type = 'ONE_OFF' then p_specific_date else null end,
         effective_from = case when p_schedule_type = 'WEEKLY' then p_effective_from else p_specific_date end,
         effective_to = case when p_schedule_type = 'WEEKLY' then p_effective_to else null end,
         start_time = p_start_time,
         end_time = p_end_time,
         room = p_room,
         notes = p_notes,
         version = version + 1,
         updated_by = auth.uid()
   where id = p_entry_id
     and version = p_expected_version
     and institution_id = public.current_app_user_institution_id()
  returning * into v_entry;
  if not found then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  perform public.timetable_write_required_audit(
    'TIMETABLE_UPDATED', 'TIMETABLE_ENTRY', v_entry.id,
    jsonb_build_object('start_time', v_before.start_time, 'end_time', v_before.end_time, 'room', v_before.room, 'status', v_before.status, 'version', v_before.version),
    jsonb_build_object('start_time', v_entry.start_time, 'end_time', v_entry.end_time, 'room', v_entry.room, 'status', v_entry.status, 'version', v_entry.version),
    null
  );

  select sub.name, sec.name into v_subject, v_section
  from public.faculty_assignments a
  join public.subjects sub on sub.id = a.subject_id
  join public.sections sec on sec.id = a.section_id
  where a.id = v_entry.faculty_assignment_id;
  v_subject := coalesce(v_subject, 'Class');
  v_section := coalesce(v_section, 'Section');
  v_week := coalesce(v_entry.specific_date, v_entry.effective_from);
  select * into v_copy from public.timetable_notification_copy(
    'TIMETABLE_UPDATED', v_subject, v_section, v_week, v_entry.start_time, v_entry.end_time, v_entry.room, false
  );

  v_event_id := public.record_notification_event_fanout(
    'TIMETABLE_UPDATED',
    'TIMETABLE_ENTRY',
    v_entry.id,
    case when v_old = v_entry.faculty_assignment_id
      then array[v_entry.faculty_assignment_id]
      else array[v_old, v_entry.faculty_assignment_id]
    end,
    v_copy.title,
    v_copy.body_text,
    '/student/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    '/faculty/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    'NORMAL',
    'timetable.updated.v1',
    jsonb_build_object('subjectName', v_subject, 'sectionName', v_section, 'date', v_week, 'removedFromSchedule', false)
  );

  perform public.timetable_write_required_audit(
    'NOTIFICATION_EVENT_CREATED', 'NOTIFICATION_EVENT', v_event_id,
    null,
    jsonb_build_object('eventKey', 'TIMETABLE_UPDATED', 'sourceEntityId', v_entry.id),
    null
  );

  insert into public.notification_operations (
    operation_key, institution_id, actor_user_id, action, source_entity_id, event_id, result
  ) values (
    v_key, public.current_app_user_institution_id(), auth.uid(),
    'TIMETABLE_UPDATE_PUBLISHED', v_entry.id, v_event_id,
    public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null)
  );

  return public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null);
end;
$$;

revoke all on function public.update_published_timetable_with_notifications(uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text)
  from public, anon;
grant execute on function public.update_published_timetable_with_notifications(uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text)
  to authenticated;

comment on function public.update_published_timetable_with_notifications(uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text) is
  'SECURITY DEFINER. Atomic published timetable update. Old ∪ new assignment audience. No client recipient IDs. No institution_id argument.';

-- ---------------------------------------------------------------------------
-- archive_published_timetable_with_notifications
-- ---------------------------------------------------------------------------
create or replace function public.archive_published_timetable_with_notifications(
  p_entry_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_existing jsonb;
  v_before public.timetable_entries%rowtype;
  v_entry public.timetable_entries%rowtype;
  v_event_id uuid;
  v_subject text;
  v_section text;
  v_copy record;
  v_week date;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  v_key := 'TIMETABLE_ARCHIVE_PUBLISHED:' || p_entry_id::text || ':' || p_expected_version::text;
  select result into v_existing from public.notification_operations where operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_before
  from public.timetable_entries
  where id = p_entry_id
    and institution_id = public.current_app_user_institution_id();
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if v_before.status <> 'PUBLISHED' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  if v_before.version <> p_expected_version then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  perform public.timetable_assert_manager_for_assignments(array[v_before.faculty_assignment_id]);

  update public.timetable_entries
     set status = 'ARCHIVED',
         version = version + 1,
         updated_by = auth.uid()
   where id = p_entry_id
     and version = p_expected_version
     and institution_id = public.current_app_user_institution_id()
  returning * into v_entry;
  if not found then
    raise exception 'TIMETABLE_CONFLICT';
  end if;

  perform public.timetable_write_required_audit(
    'TIMETABLE_ARCHIVED', 'TIMETABLE_ENTRY', v_entry.id,
    jsonb_build_object('status', 'PUBLISHED'),
    jsonb_build_object('status', 'ARCHIVED'),
    null
  );

  select sub.name, sec.name into v_subject, v_section
  from public.faculty_assignments a
  join public.subjects sub on sub.id = a.subject_id
  join public.sections sec on sec.id = a.section_id
  where a.id = v_entry.faculty_assignment_id;
  v_subject := coalesce(v_subject, 'Class');
  v_section := coalesce(v_section, 'Section');
  v_week := coalesce(v_entry.specific_date, v_entry.effective_from);
  select * into v_copy from public.timetable_notification_copy(
    'TIMETABLE_UPDATED', v_subject, v_section, v_week, v_entry.start_time, v_entry.end_time, v_entry.room, true
  );

  v_event_id := public.record_notification_event_fanout(
    'TIMETABLE_UPDATED',
    'TIMETABLE_ENTRY',
    v_entry.id,
    array[v_entry.faculty_assignment_id],
    v_copy.title,
    v_copy.body_text,
    '/student/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    '/faculty/timetable' || case when v_week is not null then '?week=' || v_week::text else '' end,
    'NORMAL',
    'timetable.updated.v1',
    jsonb_build_object('subjectName', v_subject, 'sectionName', v_section, 'removedFromSchedule', true)
  );

  perform public.timetable_write_required_audit(
    'NOTIFICATION_EVENT_CREATED', 'NOTIFICATION_EVENT', v_event_id,
    null,
    jsonb_build_object('eventKey', 'TIMETABLE_UPDATED', 'sourceEntityId', v_entry.id),
    null
  );

  insert into public.notification_operations (
    operation_key, institution_id, actor_user_id, action, source_entity_id, event_id, result
  ) values (
    v_key, public.current_app_user_institution_id(), auth.uid(),
    'TIMETABLE_ARCHIVE_PUBLISHED', v_entry.id, v_event_id,
    public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null)
  );

  return public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), null);
end;
$$;

revoke all on function public.archive_published_timetable_with_notifications(uuid, integer) from public, anon;
grant execute on function public.archive_published_timetable_with_notifications(uuid, integer) to authenticated;

comment on function public.archive_published_timetable_with_notifications(uuid, integer) is
  'SECURITY DEFINER. Atomic archive of a published timetable plus schedule-change notification. Does not expose the word ARCHIVED to students.';

-- ---------------------------------------------------------------------------
-- cancel_timetable_occurrence_with_notifications
-- ---------------------------------------------------------------------------
create or replace function public.cancel_timetable_occurrence_with_notifications(
  p_entry_id uuid,
  p_exception_date date,
  p_reason text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_existing jsonb;
  v_entry public.timetable_entries%rowtype;
  v_ex public.timetable_exceptions%rowtype;
  v_event_id uuid;
  v_subject text;
  v_section text;
  v_copy record;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  v_key := 'TIMETABLE_CANCEL:' || p_entry_id::text || ':' || p_exception_date::text || ':' || coalesce(p_expected_version, 0)::text;
  select result into v_existing from public.notification_operations where operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_entry
  from public.timetable_entries
  where id = p_entry_id
    and institution_id = public.current_app_user_institution_id();
  if not found or v_entry.status <> 'PUBLISHED' or v_entry.schedule_type <> 'WEEKLY' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  perform public.timetable_assert_manager_for_assignments(array[v_entry.faculty_assignment_id]);

  if extract(isodow from p_exception_date)::smallint is distinct from v_entry.day_of_week
     or p_exception_date < v_entry.effective_from
     or (v_entry.effective_to is not null and p_exception_date > v_entry.effective_to) then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  select * into v_ex
  from public.timetable_exceptions
  where timetable_entry_id = p_entry_id
    and exception_date = p_exception_date;

  if found then
    if p_expected_version is not null and v_ex.version <> p_expected_version then
      raise exception 'TIMETABLE_CONFLICT';
    end if;
    update public.timetable_exceptions
       set type = 'CANCELLED',
           new_start_time = null,
           new_end_time = null,
           new_room = null,
           reason = p_reason,
           version = version + 1,
           updated_by = auth.uid()
     where id = v_ex.id
       and version = v_ex.version
    returning * into v_ex;
    if not found then
      raise exception 'TIMETABLE_CONFLICT';
    end if;
  else
    insert into public.timetable_exceptions (
      institution_id, timetable_entry_id, exception_date, type, reason, version, created_by, updated_by
    ) values (
      public.current_app_user_institution_id(), p_entry_id, p_exception_date, 'CANCELLED', p_reason, 1, auth.uid(), auth.uid()
    )
    returning * into v_ex;
  end if;

  perform public.timetable_write_required_audit(
    'TIMETABLE_OCCURRENCE_CANCELLED', 'TIMETABLE_EXCEPTION', v_ex.id,
    null,
    jsonb_build_object('timetable_entry_id', p_entry_id, 'exception_date', p_exception_date, 'type', 'CANCELLED'),
    p_reason
  );

  select sub.name, sec.name into v_subject, v_section
  from public.faculty_assignments a
  join public.subjects sub on sub.id = a.subject_id
  join public.sections sec on sec.id = a.section_id
  where a.id = v_entry.faculty_assignment_id;
  v_subject := coalesce(v_subject, 'Class');
  v_section := coalesce(v_section, 'Section');
  select * into v_copy from public.timetable_notification_copy(
    'TIMETABLE_CANCELLED', v_subject, v_section, p_exception_date, v_entry.start_time, v_entry.end_time, v_entry.room, false
  );

  v_event_id := public.record_notification_event_fanout(
    'TIMETABLE_CANCELLED',
    'TIMETABLE_EXCEPTION',
    v_ex.id,
    array[v_entry.faculty_assignment_id],
    v_copy.title,
    v_copy.body_text,
    '/student/timetable?week=' || p_exception_date::text,
    '/faculty/timetable?week=' || p_exception_date::text,
    'IMPORTANT',
    'timetable.cancelled.v1',
    jsonb_build_object('subjectName', v_subject, 'sectionName', v_section, 'date', p_exception_date)
  );

  perform public.timetable_write_required_audit(
    'NOTIFICATION_EVENT_CREATED', 'NOTIFICATION_EVENT', v_event_id,
    null,
    jsonb_build_object('eventKey', 'TIMETABLE_CANCELLED', 'sourceEntityId', v_ex.id),
    null
  );

  insert into public.notification_operations (
    operation_key, institution_id, actor_user_id, action, source_entity_id, event_id, result
  ) values (
    v_key, public.current_app_user_institution_id(), auth.uid(),
    'TIMETABLE_CANCEL', v_ex.id, v_event_id,
    public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), to_jsonb(v_ex))
  );

  return public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), to_jsonb(v_ex));
end;
$$;

revoke all on function public.cancel_timetable_occurrence_with_notifications(uuid, date, text, integer)
  from public, anon;
grant execute on function public.cancel_timetable_occurrence_with_notifications(uuid, date, text, integer)
  to authenticated;

comment on function public.cancel_timetable_occurrence_with_notifications(uuid, date, text, integer) is
  'SECURITY DEFINER. Atomic cancel of one weekly occurrence plus notification to that assignment audience only.';

-- ---------------------------------------------------------------------------
-- reschedule_timetable_occurrence_with_notifications
-- ---------------------------------------------------------------------------
create or replace function public.reschedule_timetable_occurrence_with_notifications(
  p_entry_id uuid,
  p_exception_date date,
  p_new_start time,
  p_new_end time,
  p_new_room text,
  p_reason text,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_existing jsonb;
  v_entry public.timetable_entries%rowtype;
  v_ex public.timetable_exceptions%rowtype;
  v_event_id uuid;
  v_subject text;
  v_section text;
  v_copy record;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  if p_new_start is null or p_new_end is null or p_new_end <= p_new_start then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  v_key := 'TIMETABLE_RESCHEDULE:' || p_entry_id::text || ':' || p_exception_date::text || ':' || coalesce(p_expected_version, 0)::text;
  select result into v_existing from public.notification_operations where operation_key = v_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_entry
  from public.timetable_entries
  where id = p_entry_id
    and institution_id = public.current_app_user_institution_id();
  if not found or v_entry.status <> 'PUBLISHED' or v_entry.schedule_type <> 'WEEKLY' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  perform public.timetable_assert_manager_for_assignments(array[v_entry.faculty_assignment_id]);

  if extract(isodow from p_exception_date)::smallint is distinct from v_entry.day_of_week
     or p_exception_date < v_entry.effective_from
     or (v_entry.effective_to is not null and p_exception_date > v_entry.effective_to) then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  if public.timetable_core_publish_conflict(
    v_entry.id, v_entry.faculty_assignment_id, 'ONE_OFF', null,
    p_exception_date, p_exception_date, p_exception_date, p_new_start, p_new_end, p_new_room
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT';
  end if;

  select * into v_ex
  from public.timetable_exceptions
  where timetable_entry_id = p_entry_id
    and exception_date = p_exception_date;

  if found then
    if p_expected_version is not null and v_ex.version <> p_expected_version then
      raise exception 'TIMETABLE_CONFLICT';
    end if;
    update public.timetable_exceptions
       set type = 'RESCHEDULED',
           new_start_time = p_new_start,
           new_end_time = p_new_end,
           new_room = p_new_room,
           reason = p_reason,
           version = version + 1,
           updated_by = auth.uid()
     where id = v_ex.id
       and version = v_ex.version
    returning * into v_ex;
    if not found then
      raise exception 'TIMETABLE_CONFLICT';
    end if;
  else
    insert into public.timetable_exceptions (
      institution_id, timetable_entry_id, exception_date, type,
      new_start_time, new_end_time, new_room, reason, version, created_by, updated_by
    ) values (
      public.current_app_user_institution_id(), p_entry_id, p_exception_date, 'RESCHEDULED',
      p_new_start, p_new_end, p_new_room, p_reason, 1, auth.uid(), auth.uid()
    )
    returning * into v_ex;
  end if;

  perform public.timetable_write_required_audit(
    'TIMETABLE_OCCURRENCE_RESCHEDULED', 'TIMETABLE_EXCEPTION', v_ex.id,
    null,
    jsonb_build_object(
      'timetable_entry_id', p_entry_id,
      'exception_date', p_exception_date,
      'new_start_time', p_new_start,
      'new_end_time', p_new_end
    ),
    p_reason
  );

  select sub.name, sec.name into v_subject, v_section
  from public.faculty_assignments a
  join public.subjects sub on sub.id = a.subject_id
  join public.sections sec on sec.id = a.section_id
  where a.id = v_entry.faculty_assignment_id;
  v_subject := coalesce(v_subject, 'Class');
  v_section := coalesce(v_section, 'Section');
  select * into v_copy from public.timetable_notification_copy(
    'TIMETABLE_RESCHEDULED', v_subject, v_section, p_exception_date, p_new_start, p_new_end, p_new_room, false
  );

  v_event_id := public.record_notification_event_fanout(
    'TIMETABLE_RESCHEDULED',
    'TIMETABLE_EXCEPTION',
    v_ex.id,
    array[v_entry.faculty_assignment_id],
    v_copy.title,
    v_copy.body_text,
    '/student/timetable?week=' || p_exception_date::text,
    '/faculty/timetable?week=' || p_exception_date::text,
    'NORMAL',
    'timetable.rescheduled.v1',
    jsonb_build_object('subjectName', v_subject, 'sectionName', v_section, 'date', p_exception_date)
  );

  perform public.timetable_write_required_audit(
    'NOTIFICATION_EVENT_CREATED', 'NOTIFICATION_EVENT', v_event_id,
    null,
    jsonb_build_object('eventKey', 'TIMETABLE_RESCHEDULED', 'sourceEntityId', v_ex.id),
    null
  );

  insert into public.notification_operations (
    operation_key, institution_id, actor_user_id, action, source_entity_id, event_id, result
  ) values (
    v_key, public.current_app_user_institution_id(), auth.uid(),
    'TIMETABLE_RESCHEDULE', v_ex.id, v_event_id,
    public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), to_jsonb(v_ex))
  );

  return public.timetable_atomic_result(v_event_id, false, to_jsonb(v_entry), to_jsonb(v_ex));
end;
$$;

revoke all on function public.reschedule_timetable_occurrence_with_notifications(uuid, date, time, time, text, text, integer)
  from public, anon;
grant execute on function public.reschedule_timetable_occurrence_with_notifications(uuid, date, time, time, text, text, integer)
  to authenticated;

comment on function public.reschedule_timetable_occurrence_with_notifications(uuid, date, time, time, text, text, integer) is
  'SECURITY DEFINER. Atomic reschedule of one weekly occurrence plus notification to that assignment audience only.';
