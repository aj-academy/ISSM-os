-- ISSM College OS
-- Forward-compatible Timetable Concurrency, Conflict Enforcement & REAL/TEST Scope Hardening.
-- Safe whether or not 20261112183000_timetable_draft_batch.sql was previously applied.
-- Does NOT modify historical migrations or historical timetable rows.
-- Enforces faculty, section, and exception conflict rules on NEW writes only so
-- pre-existing historical rows are reported safely without breaking deployment.

do $$
begin
  if to_regclass('public.timetable_entries') is null
     or to_regclass('public.timetable_exceptions') is null
     or to_regclass('public.faculty_assignments') is null
     or to_regclass('public.data_scopes') is null
     or to_regprocedure('public.operational_scope_visible(uuid)') is null
     or to_regprocedure('public.current_app_user_default_scope_id()') is null
     or to_regprocedure('public.timetable_times_overlap(time, time, time, time)') is null
     or to_regprocedure('public.academic_enrolment_section_campus_visible(uuid)') is null
     or to_regprocedure('public.coordinator_has_scope(uuid, uuid, uuid, uuid)') is null
     or to_regprocedure('public.is_academic_admin()') is null
     or to_regprocedure('public.is_faculty_coordinator()') is null
     or to_regprocedure('public.timetable_write_required_audit(text, text, uuid, jsonb, jsonb, text)') is null then
    raise exception 'timetable concurrency hardening migration requires core timetable, campus isolation, and operational scope guard migrations';
  end if;
end $$;

create index if not exists timetable_exceptions_rescheduled_date_idx
  on public.timetable_exceptions (institution_id, exception_date)
  where type = 'RESCHEDULED';

-- Internal helper: fail-closed REAL/TEST isolation across scope_id values.
-- If either row belongs to a TEST scope, both rows must carry the exact same scope_id.
-- If neither row is TEST (REAL or unclassified NULL within the same institution), they coexist in the REAL lane.
create or replace function public.timetable_scopes_compatible(
  p_institution_id uuid,
  p_left_scope uuid,
  p_right_scope uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when p_left_scope is not distinct from p_right_scope then true
    when exists (
      select 1
      from public.data_scopes ds
      where ds.institution_id = p_institution_id
        and ds.kind = 'TEST'
        and ds.id in (p_left_scope, p_right_scope)
    ) then false
    when p_left_scope is not null and not exists (
      select 1 from public.data_scopes ds
      where ds.id = p_left_scope and ds.institution_id = p_institution_id
    ) then false
    when p_right_scope is not null and not exists (
      select 1 from public.data_scopes ds
      where ds.id = p_right_scope and ds.institution_id = p_institution_id
    ) then false
    else true
  end;
$$;

revoke all on function public.timetable_scopes_compatible(uuid, uuid, uuid) from public, anon, authenticated;

-- Internal helper: deterministic deadlock-free advisory lock acquisition across all timetable writers.
-- Always locks all distinct non-null Section IDs in ascending UUID order first,
-- then all distinct non-null Faculty Profile IDs in ascending UUID order.
create or replace function public.timetable_acquire_conflict_locks(
  p_institution_id uuid,
  p_section_ids uuid[],
  p_faculty_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if p_institution_id is null then
    return;
  end if;

  if p_section_ids is not null then
    for v_id in
      select distinct s_id
      from pg_catalog.unnest(p_section_ids) as t(s_id)
      where s_id is not null
      order by s_id
    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_institution_id::text || ':timetable:section:' || v_id::text, 0)
      );
    end loop;
  end if;

  if p_faculty_ids is not null then
    for v_id in
      select distinct f_id
      from pg_catalog.unnest(p_faculty_ids) as t(f_id)
      where f_id is not null
      order by f_id
    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_institution_id::text || ':timetable:faculty:' || v_id::text, 0)
      );
    end loop;
  end if;
end;
$$;

revoke all on function public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[]) from public, anon, authenticated;

-- Internal helper: effective date/time overlap between two timetable entries,
-- respecting back-to-back non-overlapping boundaries and CANCELLED/RESCHEDULED overrides on ONE_OFF dates.
create or replace function public.timetable_entries_schedule_overlaps(
  p_left_entry_id uuid,
  p_left_schedule_type text,
  p_left_day_of_week smallint,
  p_left_specific_date date,
  p_left_effective_from date,
  p_left_effective_to date,
  p_left_start_time time,
  p_left_end_time time,
  p_right_entry_id uuid,
  p_right_schedule_type text,
  p_right_day_of_week smallint,
  p_right_specific_date date,
  p_right_effective_from date,
  p_right_effective_to date,
  p_right_start_time time,
  p_right_end_time time
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    public.timetable_times_overlap(p_left_start_time, p_left_end_time, p_right_start_time, p_right_end_time)
    and (
      (
        p_left_schedule_type = 'WEEKLY'
        and p_right_schedule_type = 'WEEKLY'
        and p_left_day_of_week is not distinct from p_right_day_of_week
        and p_left_effective_from <= coalesce(p_right_effective_to, 'infinity'::date)
        and p_right_effective_from <= coalesce(p_left_effective_to, 'infinity'::date)
      )
      or (
        p_left_schedule_type = 'ONE_OFF'
        and p_right_schedule_type = 'ONE_OFF'
        and p_left_specific_date is not distinct from p_right_specific_date
      )
      or (
        p_left_schedule_type = 'ONE_OFF'
        and p_right_schedule_type = 'WEEKLY'
        and extract(isodow from p_left_specific_date)::smallint = p_right_day_of_week
        and p_left_specific_date >= p_right_effective_from
        and (p_right_effective_to is null or p_left_specific_date <= p_right_effective_to)
        and not exists (
          select 1
          from public.timetable_exceptions ex
          where ex.timetable_entry_id = p_right_entry_id
            and ex.exception_date = p_left_specific_date
            and ex.type in ('CANCELLED', 'RESCHEDULED')
        )
      )
      or (
        p_left_schedule_type = 'WEEKLY'
        and p_right_schedule_type = 'ONE_OFF'
        and extract(isodow from p_right_specific_date)::smallint = p_left_day_of_week
        and p_right_specific_date >= p_left_effective_from
        and (p_left_effective_to is null or p_right_specific_date <= p_left_effective_to)
        and not exists (
          select 1
          from public.timetable_exceptions ex
          where ex.timetable_entry_id = p_left_entry_id
            and ex.exception_date = p_right_specific_date
            and ex.type in ('CANCELLED', 'RESCHEDULED')
        )
      )
    );
$$;

revoke all on function public.timetable_entries_schedule_overlaps(
  uuid, text, smallint, date, date, date, time, time,
  uuid, text, smallint, date, date, date, time, time
) from public, anon, authenticated;

-- Harden published-conflict check with REAL/TEST scope isolation and RESCHEDULED exception awareness.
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
set search_path = pg_catalog, public
as $$
declare
  v_faculty uuid;
  v_section uuid;
  v_institution uuid;
  v_assignment_scope uuid;
  v_actor_scope uuid;
begin
  v_institution := public.current_app_user_institution_id();
  v_actor_scope := public.current_app_user_default_scope_id();

  select a.faculty_profile_id, a.section_id, a.scope_id
    into v_faculty, v_section, v_assignment_scope
  from public.faculty_assignments a
  where a.id = p_assignment_id
    and a.institution_id = v_institution
    and public.operational_scope_visible(a.scope_id);
  if v_faculty is null then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  if not public.timetable_scopes_compatible(v_institution, v_actor_scope, v_assignment_scope) then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;

  if exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = v_institution
      and e.status = 'PUBLISHED'
      and e.id is distinct from p_entry_id
      and public.timetable_scopes_compatible(v_institution, v_actor_scope, e.scope_id)
      and (
        a.faculty_profile_id = v_faculty
        or a.section_id = v_section
        or (
          p_room is not null and btrim(p_room) <> ''
          and e.room is not null and btrim(e.room) <> ''
          and lower(btrim(e.room)) = lower(btrim(p_room))
        )
      )
      and public.timetable_entries_schedule_overlaps(
        p_entry_id, p_schedule_type, p_day_of_week, p_specific_date, p_effective_from, p_effective_to, p_start_time, p_end_time,
        e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
      )
  ) then
    return true;
  end if;

  if exists (
    select 1
    from public.timetable_exceptions ex
    join public.timetable_entries e on e.id = ex.timetable_entry_id
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = v_institution
      and e.status = 'PUBLISHED'
      and ex.type = 'RESCHEDULED'
      and ex.new_start_time is not null
      and ex.new_end_time is not null
      and e.id is distinct from p_entry_id
      and public.timetable_scopes_compatible(v_institution, v_actor_scope, e.scope_id)
      and (
        a.faculty_profile_id = v_faculty
        or a.section_id = v_section
        or (
          p_room is not null and btrim(p_room) <> ''
          and coalesce(ex.new_room, e.room) is not null
          and btrim(coalesce(ex.new_room, e.room)) <> ''
          and lower(btrim(coalesce(ex.new_room, e.room))) = lower(btrim(p_room))
        )
      )
      and public.timetable_entries_schedule_overlaps(
        p_entry_id, p_schedule_type, p_day_of_week, p_specific_date, p_effective_from, p_effective_to, p_start_time, p_end_time,
        e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
      )
  ) then
    return true;
  end if;

  return false;
end;
$$;

revoke all on function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
  from public, anon, authenticated;

-- Trigger 1 (runs after *_scope_assign_guard due to zz_ prefix):
-- Acquires deterministic advisory locks and enforces section/faculty/published/exception overlap safety
-- across ALL writers to public.timetable_entries (batch RPC, individual drafts, publish, updates).
create or replace function public.timetable_entries_enforce_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_assignment public.faculty_assignments%rowtype;
  v_old_assignment public.faculty_assignments%rowtype;
  v_section_ids uuid[];
  v_faculty_ids uuid[];
  v_pub_conflict boolean := false;
  v_any_conflict boolean := false;
begin
  if new.status = 'ARCHIVED' then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.status = old.status
     and new.faculty_assignment_id = old.faculty_assignment_id
     and new.schedule_type = old.schedule_type
     and new.day_of_week is not distinct from old.day_of_week
     and new.specific_date is not distinct from old.specific_date
     and new.effective_from is not distinct from old.effective_from
     and new.effective_to is not distinct from old.effective_to
     and new.start_time = old.start_time
     and new.end_time = old.end_time
     and new.room is not distinct from old.room
     and new.scope_id is not distinct from old.scope_id
     and new.institution_id = old.institution_id then
    return new;
  end if;

  select * into v_assignment
  from public.faculty_assignments a
  where a.id = new.faculty_assignment_id
    and a.institution_id = new.institution_id;
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if auth.uid() is not null and not public.operational_scope_visible(v_assignment.scope_id) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if not public.timetable_scopes_compatible(new.institution_id, new.scope_id, v_assignment.scope_id) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_section_ids := array[v_assignment.section_id];
  v_faculty_ids := array[v_assignment.faculty_profile_id];

  if tg_op = 'UPDATE' and old.faculty_assignment_id is distinct from new.faculty_assignment_id then
    select * into v_old_assignment
    from public.faculty_assignments a
    where a.id = old.faculty_assignment_id
      and a.institution_id = old.institution_id;
    if found then
      v_section_ids := v_section_ids || v_old_assignment.section_id;
      v_faculty_ids := v_faculty_ids || v_old_assignment.faculty_profile_id;
    end if;
  end if;

  perform public.timetable_acquire_conflict_locks(new.institution_id, v_section_ids, v_faculty_ids);

  -- Lock potentially colliding existing entries in compatible scope for transaction consistency.
  perform e.id
  from public.timetable_entries e
  join public.faculty_assignments a on a.id = e.faculty_assignment_id
  where e.institution_id = new.institution_id
    and e.status in ('DRAFT', 'PUBLISHED')
    and e.id is distinct from new.id
    and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
    and (
      a.section_id = any(v_section_ids)
      or a.faculty_profile_id = any(v_faculty_ids)
    )
  order by e.id
  for update;

  select exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = new.institution_id
      and e.status = 'PUBLISHED'
      and e.id is distinct from new.id
      and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
      and (
        a.section_id = v_assignment.section_id
        or a.faculty_profile_id = v_assignment.faculty_profile_id
        or (
          new.status = 'PUBLISHED'
          and new.room is not null and btrim(new.room) <> ''
          and e.room is not null and btrim(e.room) <> ''
          and lower(btrim(e.room)) = lower(btrim(new.room))
        )
      )
      and public.timetable_entries_schedule_overlaps(
        new.id, new.schedule_type, new.day_of_week, new.specific_date, new.effective_from, new.effective_to, new.start_time, new.end_time,
        e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
      )
  ) or exists (
    select 1
    from public.timetable_exceptions ex
    join public.timetable_entries e on e.id = ex.timetable_entry_id
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = new.institution_id
      and e.status = 'PUBLISHED'
      and ex.type = 'RESCHEDULED'
      and ex.new_start_time is not null
      and ex.new_end_time is not null
      and e.id is distinct from new.id
      and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
      and (
        a.section_id = v_assignment.section_id
        or a.faculty_profile_id = v_assignment.faculty_profile_id
        or (
          new.status = 'PUBLISHED'
          and new.room is not null and btrim(new.room) <> ''
          and coalesce(ex.new_room, e.room) is not null
          and btrim(coalesce(ex.new_room, e.room)) <> ''
          and lower(btrim(coalesce(ex.new_room, e.room))) = lower(btrim(new.room))
        )
      )
      and public.timetable_entries_schedule_overlaps(
        new.id, new.schedule_type, new.day_of_week, new.specific_date, new.effective_from, new.effective_to, new.start_time, new.end_time,
        e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
      )
  ) into v_pub_conflict;

  if v_pub_conflict then
    if new.status = 'DRAFT' then
      raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
    end if;
    raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
  end if;

  select exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = new.institution_id
      and e.status = 'DRAFT'
      and e.id is distinct from new.id
      and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
      and (
        a.section_id = v_assignment.section_id
        or a.faculty_profile_id = v_assignment.faculty_profile_id
      )
      and public.timetable_entries_schedule_overlaps(
        new.id, new.schedule_type, new.day_of_week, new.specific_date, new.effective_from, new.effective_to, new.start_time, new.end_time,
        e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
      )
  ) into v_any_conflict;

  if v_any_conflict then
    raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
  end if;

  return new;
end;
$$;

revoke all on function public.timetable_entries_enforce_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_entries_conflict_guard on public.timetable_entries;
create trigger zz_timetable_entries_conflict_guard
before insert or update on public.timetable_entries
for each row execute function public.timetable_entries_enforce_conflict_guard();

-- Trigger 2: protects RESCHEDULED exceptions against concurrent DRAFT/PUBLISHED allocations & sibling reschedules.
create or replace function public.timetable_exceptions_enforce_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_parent public.timetable_entries%rowtype;
  v_assignment public.faculty_assignments%rowtype;
  v_effective_room text;
begin
  if new.type <> 'RESCHEDULED' then
    return new;
  end if;

  select * into v_parent
  from public.timetable_entries e
  where e.id = new.timetable_entry_id
    and e.institution_id = new.institution_id;
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if v_parent.status = 'ARCHIVED' then
    return new;
  end if;

  select * into v_assignment
  from public.faculty_assignments a
  where a.id = v_parent.faculty_assignment_id
    and a.institution_id = new.institution_id;
  if not found then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if not public.timetable_scopes_compatible(new.institution_id, new.scope_id, v_parent.scope_id) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  perform public.timetable_acquire_conflict_locks(
    new.institution_id,
    array[v_assignment.section_id],
    array[v_assignment.faculty_profile_id]
  );

  v_effective_room := coalesce(new.new_room, v_parent.room);

  if exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = new.institution_id
      and e.status in ('DRAFT', 'PUBLISHED')
      and e.id <> v_parent.id
      and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
      and (
        a.section_id = v_assignment.section_id
        or a.faculty_profile_id = v_assignment.faculty_profile_id
        or (
          e.status = 'PUBLISHED'
          and v_effective_room is not null and btrim(v_effective_room) <> ''
          and e.room is not null and btrim(e.room) <> ''
          and lower(btrim(e.room)) = lower(btrim(v_effective_room))
        )
      )
      and public.timetable_entries_schedule_overlaps(
        v_parent.id, 'ONE_OFF', null, new.exception_date, new.exception_date, null, new.new_start_time, new.new_end_time,
        e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
      )
  ) or exists (
    select 1
    from public.timetable_exceptions ex
    join public.timetable_entries e on e.id = ex.timetable_entry_id
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = new.institution_id
      and e.status in ('DRAFT', 'PUBLISHED')
      and ex.type = 'RESCHEDULED'
      and ex.id is distinct from new.id
      and ex.exception_date = new.exception_date
      and ex.new_start_time is not null
      and ex.new_end_time is not null
      and public.timetable_scopes_compatible(new.institution_id, new.scope_id, e.scope_id)
      and (
        a.section_id = v_assignment.section_id
        or a.faculty_profile_id = v_assignment.faculty_profile_id
        or (
          e.status = 'PUBLISHED'
          and v_effective_room is not null and btrim(v_effective_room) <> ''
          and coalesce(ex.new_room, e.room) is not null
          and btrim(coalesce(ex.new_room, e.room)) <> ''
          and lower(btrim(coalesce(ex.new_room, e.room))) = lower(btrim(v_effective_room))
        )
      )
      and public.timetable_times_overlap(new.new_start_time, new.new_end_time, ex.new_start_time, ex.new_end_time)
  ) then
    raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
  end if;

  return new;
end;
$$;

revoke all on function public.timetable_exceptions_enforce_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_exceptions_conflict_guard on public.timetable_exceptions;
create trigger zz_timetable_exceptions_conflict_guard
before insert or update on public.timetable_exceptions
for each row execute function public.timetable_exceptions_enforce_conflict_guard();

-- Trigger 3: prevents re-mapping a faculty_assignment onto a conflicting section/faculty while active entries exist.
create or replace function public.faculty_assignments_timetable_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_entry public.timetable_entries%rowtype;
begin
  if new.status <> 'ACTIVE' then
    return new;
  end if;

  if new.faculty_profile_id = old.faculty_profile_id
     and new.section_id = old.section_id
     and new.status = old.status
     and new.scope_id is not distinct from old.scope_id then
    return new;
  end if;

  if not exists (
    select 1
    from public.timetable_entries e
    where e.faculty_assignment_id = new.id
      and e.institution_id = new.institution_id
      and e.status in ('DRAFT', 'PUBLISHED')
  ) then
    return new;
  end if;

  perform public.timetable_acquire_conflict_locks(
    new.institution_id,
    array[old.section_id, new.section_id],
    array[old.faculty_profile_id, new.faculty_profile_id]
  );

  for v_entry in
    select *
    from public.timetable_entries e
    where e.faculty_assignment_id = new.id
      and e.institution_id = new.institution_id
      and e.status in ('DRAFT', 'PUBLISHED')
    order by e.id
  loop
    if exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = new.institution_id
        and e.status in ('DRAFT', 'PUBLISHED')
        and e.id <> v_entry.id
        and a.id <> new.id
        and public.timetable_scopes_compatible(new.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = new.section_id
          or a.faculty_profile_id = new.faculty_profile_id
        )
        and public.timetable_entries_schedule_overlaps(
          v_entry.id, v_entry.schedule_type, v_entry.day_of_week, v_entry.specific_date, v_entry.effective_from, v_entry.effective_to, v_entry.start_time, v_entry.end_time,
          e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
        )
    ) or exists (
      select 1
      from public.timetable_exceptions ex
      join public.timetable_entries e on e.id = ex.timetable_entry_id
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = new.institution_id
        and e.status = 'PUBLISHED'
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and e.id <> v_entry.id
        and a.id <> new.id
        and public.timetable_scopes_compatible(new.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = new.section_id
          or a.faculty_profile_id = new.faculty_profile_id
        )
        and public.timetable_entries_schedule_overlaps(
          v_entry.id, v_entry.schedule_type, v_entry.day_of_week, v_entry.specific_date, v_entry.effective_from, v_entry.effective_to, v_entry.start_time, v_entry.end_time,
          e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
        )
    ) then
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.faculty_assignments_timetable_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_faculty_assignments_timetable_conflict_guard on public.faculty_assignments;
create trigger zz_faculty_assignments_timetable_conflict_guard
before update of faculty_profile_id, section_id, status, scope_id on public.faculty_assignments
for each row execute function public.faculty_assignments_timetable_conflict_guard();

-- Atomic, scope-isolated batch draft save RPC.
-- Preserves all security and conflict checks regardless of whether 20261112183000 was previously applied.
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
  v_actor_scope uuid;
  v_change jsonb;
  v_assignment public.faculty_assignments%rowtype;
  v_ids uuid[] := '{}';
  v_faculty_ids uuid[] := '{}';
  v_entry public.timetable_entries%rowtype;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;
  if p_section_id is null or pg_catalog.jsonb_typeof(p_changes) <> 'array' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;
  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;
  v_actor_scope := public.current_app_user_default_scope_id();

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

    if not public.operational_scope_visible(v_assignment.scope_id)
       or not public.timetable_scopes_compatible(v_institution, v_actor_scope, v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    v_faculty_ids := pg_catalog.array_append(v_faculty_ids, v_assignment.faculty_profile_id);
    v_ids := pg_catalog.array_append(v_ids, v_assignment.id);
  end loop;

  if public.is_academic_admin() then
    if not public.academic_enrolment_section_campus_visible(p_section_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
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
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
  else
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  perform public.timetable_acquire_conflict_locks(
    v_institution,
    array[p_section_id],
    v_faculty_ids
  );

  perform entry.id
  from public.timetable_entries entry
  join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
  where entry.institution_id = v_institution
    and entry.status in ('DRAFT', 'PUBLISHED')
    and public.timetable_scopes_compatible(v_institution, v_actor_scope, entry.scope_id)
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
    raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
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
      raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
    end if;

    if exists (
      select 1
      from public.timetable_entries entry
      join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
      join public.faculty_assignments proposed
        on proposed.id = (v_change->>'facultyAssignmentId')::uuid
      where entry.institution_id = v_institution
        and entry.status = 'DRAFT'
        and public.timetable_scopes_compatible(v_institution, v_actor_scope, entry.scope_id)
        and (
          assignment.section_id = p_section_id
          or assignment.faculty_profile_id = proposed.faculty_profile_id
        )
        and public.timetable_entries_schedule_overlaps(
          null,
          'WEEKLY',
          (v_change->>'dayOfWeek')::smallint,
          null,
          (v_change->>'effectiveFrom')::date,
          null,
          (v_change->>'startTime')::time,
          (v_change->>'endTime')::time,
          entry.id,
          entry.schedule_type,
          entry.day_of_week,
          entry.specific_date,
          entry.effective_from,
          entry.effective_to,
          entry.start_time,
          entry.end_time
        )
    ) then
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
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
      scope_id,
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
      v_actor_scope,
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
  'Inserts weekly timetable drafts atomically under deterministic section/faculty advisory locks, strict REAL/TEST scope isolation, and campus/coordinator authorization.';

-- =============================================================================
-- MANUAL ROLLBACK REFERENCE (do not execute automatically during migration)
-- =============================================================================
-- drop trigger if exists zz_faculty_assignments_timetable_conflict_guard on public.faculty_assignments;
-- drop trigger if exists zz_timetable_exceptions_conflict_guard on public.timetable_exceptions;
-- drop trigger if exists zz_timetable_entries_conflict_guard on public.timetable_entries;
-- drop function if exists public.faculty_assignments_timetable_conflict_guard();
-- drop function if exists public.timetable_exceptions_enforce_conflict_guard();
-- drop function if exists public.timetable_entries_enforce_conflict_guard();
-- drop function if exists public.save_timetable_draft_batch(uuid, jsonb);
-- drop function if exists public.timetable_entries_schedule_overlaps(uuid, text, smallint, date, date, date, time, time, uuid, text, smallint, date, date, date, time, time);
-- drop function if exists public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[]);
-- drop function if exists public.timetable_scopes_compatible(uuid, uuid, uuid);
-- drop index if exists public.timetable_exceptions_rescheduled_date_idx;
-- Note: if save_timetable_draft_batch or timetable_core_publish_conflict existed previously,
-- restore their prior definitions from 20261112183000 / 20260912250000 after rollback.

