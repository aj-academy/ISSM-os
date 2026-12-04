-- ISSM College OS
-- Forward-compatible Timetable Concurrency, Conflict Enforcement & REAL/TEST Scope Hardening.
-- Safe whether or not 20261112183000_timetable_draft_batch.sql was previously applied.
-- Does NOT modify historical migrations or historical timetable rows.
-- Enforces faculty, section, room, and exception conflict rules on NEW writes only so
-- pre-existing historical rows are reported safely without breaking deployment.
--
-- Global Lock Hierarchy across ALL timetable and assignment writers (Tiers 0 -> 4):
--   Tier 0: Target / parent public.timetable_entries row lock (FOR SHARE / update target, ordered by id)
--   Tier 1: Referenced public.faculty_assignments row lock (FOR SHARE / update target, ordered by id)
--   Tier 2: pg_advisory_xact_lock on (institution_id, 'section', section_id) in ascending UUID order
--   Tier 3: pg_advisory_xact_lock on (institution_id, 'faculty', faculty_profile_id) in ascending UUID order
--   Tier 4: pg_advisory_xact_lock on (institution_id, 'room', lower(btrim(room))) in ascending C order
-- Conflict queries after Tier 4 run as plain READ COMMITTED SELECTs (never taking sibling row locks
-- after advisory locks) to prevent row-lock / advisory-lock cycles.
-- Boundary note: Single SQL statements (including multi-row INSERT/UPDATE via AFTER statement
-- transition-table triggers) and save_timetable_draft_batch acquire all Tier 0-4 locks in one
-- sorted pass per institution. Callers issuing multiple separate DML statements inside a manual
-- explicit BEGIN..COMMIT block or multi-row heap UPDATEs whose target rows are scanned in opposite
-- heap order before AFTER triggers fire remain subject to PostgreSQL deadlock detection (40P01).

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

-- Drop legacy 3-arg signature if a prior revision existed.
drop function if exists public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[]);

-- Internal helper: acquire Tiers 2 -> 4 advisory locks in deterministic sorted order:
--   1. All distinct non-null Section IDs in ascending UUID order
--   2. All distinct non-null Faculty Profile IDs in ascending UUID order
--   3. All distinct non-empty normalized Room keys (lower(btrim(room))) in ascending C collation order
create or replace function public.timetable_acquire_conflict_locks(
  p_institution_id uuid,
  p_section_ids uuid[],
  p_faculty_ids uuid[],
  p_rooms text[] default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_room text;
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

  if p_rooms is not null then
    for v_room in
      select rooms.norm_room
      from (
        select distinct pg_catalog.lower(pg_catalog.btrim(r_name)) as norm_room
        from pg_catalog.unnest(p_rooms) as t(r_name)
        where r_name is not null
          and pg_catalog.btrim(r_name) <> ''
      ) rooms
      order by rooms.norm_room collate "C"
    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_institution_id::text || ':timetable:room:' || v_room, 0)
      );
    end loop;
  end if;
end;
$$;

revoke all on function public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[], text[]) from public, anon, authenticated;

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
          p_room is not null and pg_catalog.btrim(p_room) <> ''
          and e.room is not null and pg_catalog.btrim(e.room) <> ''
          and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(pg_catalog.btrim(p_room))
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
          p_room is not null and pg_catalog.btrim(p_room) <> ''
          and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
          and pg_catalog.lower(
            coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
          ) = pg_catalog.lower(pg_catalog.btrim(p_room))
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

-- Drop legacy row-level trigger names if they were applied in an earlier candidate.
drop trigger if exists zz_timetable_entries_conflict_guard on public.timetable_entries;
drop trigger if exists zz_timetable_exceptions_conflict_guard on public.timetable_exceptions;
drop trigger if exists zz_faculty_assignments_timetable_conflict_guard on public.faculty_assignments;
drop function if exists public.timetable_entries_enforce_conflict_guard();
drop function if exists public.timetable_exceptions_enforce_conflict_guard();

-- Internal statement-batch validator for timetable_entries (Tier 1 -> Tiers 2..4 -> symmetric checks).
-- Acquires FOR SHARE locks on all referenced faculty_assignments BEFORE reading section/faculty IDs
-- and BEFORE acquiring advisory locks for sections, faculty, and normalized rooms.
create or replace function public.timetable_validate_entry_ids(
  p_institution_id uuid,
  p_entry_ids uuid[],
  p_extra_assignment_ids uuid[] default null,
  p_extra_rooms text[] default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_section_ids uuid[];
  v_faculty_ids uuid[];
  v_rooms text[];
  v_entry public.timetable_entries%rowtype;
  v_assignment public.faculty_assignments%rowtype;
  v_ex public.timetable_exceptions%rowtype;
  v_effective_room text;
  v_pub_conflict boolean := false;
  v_draft_conflict boolean := false;
begin
  if p_institution_id is null
     or p_entry_ids is null
     or pg_catalog.cardinality(p_entry_ids) = 0 then
    return;
  end if;

  -- Tier 1: Lock all referenced faculty_assignments FOR SHARE in ascending id order
  -- BEFORE reading section_id/faculty_profile_id so concurrent assignment remaps cannot race.
  perform a.id
  from public.faculty_assignments a
  where a.institution_id = p_institution_id
    and a.id in (
      select e.faculty_assignment_id
      from public.timetable_entries e
      where e.id = any(p_entry_ids)
        and e.institution_id = p_institution_id
        and e.status <> 'ARCHIVED'
      union
      select extra_aid
      from pg_catalog.unnest(coalesce(p_extra_assignment_ids, '{}'::uuid[])) as t(extra_aid)
      where extra_aid is not null
    )
  order by a.id
  for share;

  -- Validate assignment integrity & scope visibility before acquiring resource advisory locks.
  for v_entry in
    select e.*
    from public.timetable_entries e
    where e.id = any(p_entry_ids)
      and e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
    order by e.id
  loop
    select * into v_assignment
    from public.faculty_assignments a
    where a.id = v_entry.faculty_assignment_id
      and a.institution_id = v_entry.institution_id;
    if not found then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if auth.uid() is not null and not public.operational_scope_visible(v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if not public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
  end loop;

  -- Gather ALL distinct sections, faculty, and non-empty rooms from locked assignments and entries.
  select coalesce(pg_catalog.array_agg(distinct a.section_id), '{}'::uuid[]),
         coalesce(pg_catalog.array_agg(distinct a.faculty_profile_id), '{}'::uuid[])
    into v_section_ids, v_faculty_ids
  from public.faculty_assignments a
  where a.institution_id = p_institution_id
    and a.id in (
      select e.faculty_assignment_id
      from public.timetable_entries e
      where e.id = any(p_entry_ids)
        and e.institution_id = p_institution_id
        and e.status <> 'ARCHIVED'
      union
      select extra_aid
      from pg_catalog.unnest(coalesce(p_extra_assignment_ids, '{}'::uuid[])) as t(extra_aid)
      where extra_aid is not null
    );

  select coalesce(pg_catalog.array_agg(distinct r.room_name), '{}'::text[])
    into v_rooms
  from (
    select e.room as room_name
    from public.timetable_entries e
    where e.id = any(p_entry_ids)
      and e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
      and e.room is not null
      and pg_catalog.btrim(e.room) <> ''
    union all
    select ex.new_room as room_name
    from public.timetable_exceptions ex
    where ex.timetable_entry_id = any(p_entry_ids)
      and ex.institution_id = p_institution_id
      and ex.type = 'RESCHEDULED'
      and ex.new_room is not null
      and pg_catalog.btrim(ex.new_room) <> ''
    union all
    select extra_room as room_name
    from pg_catalog.unnest(coalesce(p_extra_rooms, '{}'::text[])) as t(extra_room)
    where extra_room is not null
      and pg_catalog.btrim(extra_room) <> ''
  ) r;

  -- Tiers 2 -> 4: Section asc -> Faculty asc -> Normalized Room asc
  perform public.timetable_acquire_conflict_locks(
    p_institution_id,
    v_section_ids,
    v_faculty_ids,
    v_rooms
  );

  -- Validate every entry in deterministic id order using a fresh READ COMMITTED snapshot
  -- (sees all committed sibling transactions AND every row from the current SQL statement).
  for v_entry in
    select e.*
    from public.timetable_entries e
    where e.id = any(p_entry_ids)
      and e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
    order by e.id
  loop
    select * into v_assignment
    from public.faculty_assignments a
    where a.id = v_entry.faculty_assignment_id
      and a.institution_id = v_entry.institution_id;

    -- 1. Published conflicts (PUBLISHED entries + RESCHEDULED exceptions on PUBLISHED parents)
    select exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_entry.institution_id
        and e.status = 'PUBLISHED'
        and e.id <> v_entry.id
        and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
          or (
            v_entry.status = 'PUBLISHED'
            and v_entry.room is not null and pg_catalog.btrim(v_entry.room) <> ''
            and e.room is not null and pg_catalog.btrim(e.room) <> ''
            and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(pg_catalog.btrim(v_entry.room))
          )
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
      where e.institution_id = v_entry.institution_id
        and e.status = 'PUBLISHED'
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and e.id <> v_entry.id
        and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
          or (
            v_entry.status = 'PUBLISHED'
            and v_entry.room is not null and pg_catalog.btrim(v_entry.room) <> ''
            and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
            and pg_catalog.lower(
              coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
            ) = pg_catalog.lower(pg_catalog.btrim(v_entry.room))
          )
        )
        and public.timetable_entries_schedule_overlaps(
          v_entry.id, v_entry.schedule_type, v_entry.day_of_week, v_entry.specific_date, v_entry.effective_from, v_entry.effective_to, v_entry.start_time, v_entry.end_time,
          e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
        )
    ) into v_pub_conflict;

    if v_pub_conflict then
      if v_entry.status = 'DRAFT' then
        raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
      end if;
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
    end if;

    -- 2. Draft conflicts (DRAFT entries + RESCHEDULED exceptions on DRAFT parents)
    select exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_entry.institution_id
        and e.status = 'DRAFT'
        and e.id <> v_entry.id
        and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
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
      where e.institution_id = v_entry.institution_id
        and e.status = 'DRAFT'
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and e.id <> v_entry.id
        and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
        )
        and public.timetable_entries_schedule_overlaps(
          v_entry.id, v_entry.schedule_type, v_entry.day_of_week, v_entry.specific_date, v_entry.effective_from, v_entry.effective_to, v_entry.start_time, v_entry.end_time,
          e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
        )
    ) into v_draft_conflict;

    if v_draft_conflict then
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
    end if;

    -- 3. Any existing RESCHEDULED exceptions owned by v_entry itself (e.g. assignment/status/room UPDATE)
    for v_ex in
      select ex.*
      from public.timetable_exceptions ex
      where ex.timetable_entry_id = v_entry.id
        and ex.institution_id = v_entry.institution_id
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
      order by ex.id
    loop
      v_effective_room := coalesce(
        nullif(pg_catalog.btrim(v_ex.new_room), ''),
        nullif(pg_catalog.btrim(v_entry.room), '')
      );

      if exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.institution_id = v_entry.institution_id
          and e.status = 'PUBLISHED'
          and e.id <> v_entry.id
          and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_assignment.section_id
            or a.faculty_profile_id = v_assignment.faculty_profile_id
            or (
              v_entry.status = 'PUBLISHED'
              and v_effective_room is not null
              and e.room is not null and pg_catalog.btrim(e.room) <> ''
              and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(v_effective_room)
            )
          )
          and public.timetable_entries_schedule_overlaps(
            v_entry.id, 'ONE_OFF', null, v_ex.exception_date, v_ex.exception_date, null, v_ex.new_start_time, v_ex.new_end_time,
            e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
          )
      ) or exists (
        select 1
        from public.timetable_exceptions ex
        join public.timetable_entries e on e.id = ex.timetable_entry_id
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.institution_id = v_entry.institution_id
          and e.status = 'PUBLISHED'
          and ex.type = 'RESCHEDULED'
          and ex.id <> v_ex.id
          and ex.exception_date = v_ex.exception_date
          and ex.new_start_time is not null
          and ex.new_end_time is not null
          and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_assignment.section_id
            or a.faculty_profile_id = v_assignment.faculty_profile_id
            or (
              v_entry.status = 'PUBLISHED'
              and v_effective_room is not null
              and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
              and pg_catalog.lower(
                coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
              ) = pg_catalog.lower(v_effective_room)
            )
          )
          and public.timetable_times_overlap(v_ex.new_start_time, v_ex.new_end_time, ex.new_start_time, ex.new_end_time)
      ) then
        if v_entry.status = 'DRAFT' then
          raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
        end if;
        raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
      end if;

      if exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.institution_id = v_entry.institution_id
          and e.status = 'DRAFT'
          and e.id <> v_entry.id
          and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_assignment.section_id
            or a.faculty_profile_id = v_assignment.faculty_profile_id
          )
          and public.timetable_entries_schedule_overlaps(
            v_entry.id, 'ONE_OFF', null, v_ex.exception_date, v_ex.exception_date, null, v_ex.new_start_time, v_ex.new_end_time,
            e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
          )
      ) or exists (
        select 1
        from public.timetable_exceptions ex
        join public.timetable_entries e on e.id = ex.timetable_entry_id
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.institution_id = v_entry.institution_id
          and e.status = 'DRAFT'
          and ex.type = 'RESCHEDULED'
          and ex.id <> v_ex.id
          and ex.exception_date = v_ex.exception_date
          and ex.new_start_time is not null
          and ex.new_end_time is not null
          and public.timetable_scopes_compatible(v_entry.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_assignment.section_id
            or a.faculty_profile_id = v_assignment.faculty_profile_id
          )
          and public.timetable_times_overlap(v_ex.new_start_time, v_ex.new_end_time, ex.new_start_time, ex.new_end_time)
      ) then
        raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
      end if;
    end loop;
  end loop;
end;
$$;

revoke all on function public.timetable_validate_entry_ids(uuid, uuid[], uuid[], text[]) from public, anon, authenticated;

-- Trigger 1A (statement-level AFTER INSERT): validates all inserted timetable_entries in sorted batch order.
create or replace function public.timetable_entries_insert_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch record;
begin
  for v_batch in
    select n.institution_id,
           pg_catalog.array_agg(n.id order by n.id) as entry_ids
    from new_rows n
    where n.status <> 'ARCHIVED'
    group by n.institution_id
    order by n.institution_id
  loop
    perform public.timetable_validate_entry_ids(
      v_batch.institution_id,
      v_batch.entry_ids,
      null,
      null
    );
  end loop;

  return null;
end;
$$;

revoke all on function public.timetable_entries_insert_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_entries_insert_conflict_guard on public.timetable_entries;
create trigger zz_timetable_entries_insert_conflict_guard
after insert on public.timetable_entries
referencing new table as new_rows
for each statement execute function public.timetable_entries_insert_conflict_guard();

-- Trigger 1B (statement-level AFTER UPDATE): validates all updated timetable_entries in sorted batch order.
create or replace function public.timetable_entries_update_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch record;
begin
  for v_batch in
    select n.institution_id,
           pg_catalog.array_agg(n.id order by n.id) as entry_ids,
           coalesce(
             pg_catalog.array_agg(distinct o.faculty_assignment_id) filter (
               where o.faculty_assignment_id is distinct from n.faculty_assignment_id
             ),
             '{}'::uuid[]
           ) as extra_assignment_ids,
           coalesce(
             pg_catalog.array_agg(distinct o.room) filter (
               where o.room is distinct from n.room
                 and o.room is not null
                 and pg_catalog.btrim(o.room) <> ''
             ),
             '{}'::text[]
           ) as extra_rooms
    from new_rows n
    join old_rows o on o.id = n.id
    where n.status <> 'ARCHIVED'
      and (
        n.status is distinct from o.status
        or n.faculty_assignment_id is distinct from o.faculty_assignment_id
        or n.schedule_type is distinct from o.schedule_type
        or n.day_of_week is distinct from o.day_of_week
        or n.specific_date is distinct from o.specific_date
        or n.effective_from is distinct from o.effective_from
        or n.effective_to is distinct from o.effective_to
        or n.start_time is distinct from o.start_time
        or n.end_time is distinct from o.end_time
        or n.room is distinct from o.room
        or n.scope_id is distinct from o.scope_id
        or n.institution_id is distinct from o.institution_id
      )
    group by n.institution_id
    order by n.institution_id
  loop
    perform public.timetable_validate_entry_ids(
      v_batch.institution_id,
      v_batch.entry_ids,
      v_batch.extra_assignment_ids,
      v_batch.extra_rooms
    );
  end loop;

  return null;
end;
$$;

revoke all on function public.timetable_entries_update_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_entries_update_conflict_guard on public.timetable_entries;
create trigger zz_timetable_entries_update_conflict_guard
after update on public.timetable_entries
referencing old table as old_rows new table as new_rows
for each statement execute function public.timetable_entries_update_conflict_guard();

-- Internal statement-batch validator for RESCHEDULED exceptions (Tier 0 -> Tier 1 -> Tiers 2..4).
-- Symmetric across both PUBLISHED and DRAFT entries/exceptions and preserves PUBLISHED room collision checks.
create or replace function public.timetable_validate_exception_ids(
  p_institution_id uuid,
  p_exception_ids uuid[],
  p_extra_entry_ids uuid[] default null,
  p_extra_rooms text[] default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_section_ids uuid[];
  v_faculty_ids uuid[];
  v_rooms text[];
  v_ex public.timetable_exceptions%rowtype;
  v_parent public.timetable_entries%rowtype;
  v_assignment public.faculty_assignments%rowtype;
  v_effective_room text;
  v_pub_conflict boolean := false;
  v_draft_conflict boolean := false;
begin
  if p_institution_id is null
     or p_exception_ids is null
     or pg_catalog.cardinality(p_exception_ids) = 0 then
    return;
  end if;

  -- Tier 0: Lock parent timetable_entries rows FOR SHARE in ascending id order.
  perform e.id
  from public.timetable_entries e
  where e.institution_id = p_institution_id
    and e.id in (
      select ex.timetable_entry_id
      from public.timetable_exceptions ex
      where ex.id = any(p_exception_ids)
        and ex.institution_id = p_institution_id
        and ex.type = 'RESCHEDULED'
      union
      select extra_eid
      from pg_catalog.unnest(coalesce(p_extra_entry_ids, '{}'::uuid[])) as t(extra_eid)
      where extra_eid is not null
    )
  order by e.id
  for share;

  -- Verify every exception belongs to a parent entry in the same institution & compatible scope.
  for v_ex in
    select ex.*
    from public.timetable_exceptions ex
    where ex.id = any(p_exception_ids)
      and ex.institution_id = p_institution_id
      and ex.type = 'RESCHEDULED'
    order by ex.id
  loop
    select * into v_parent
    from public.timetable_entries e
    where e.id = v_ex.timetable_entry_id
      and e.institution_id = v_ex.institution_id;
    if not found then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if not public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, v_parent.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
  end loop;

  -- Tier 1: Lock parent assignments FOR SHARE in ascending id order BEFORE reading section/faculty IDs.
  perform a.id
  from public.faculty_assignments a
  where a.institution_id = p_institution_id
    and a.id in (
      select e.faculty_assignment_id
      from public.timetable_entries e
      where e.institution_id = p_institution_id
        and e.status <> 'ARCHIVED'
        and e.id in (
          select ex.timetable_entry_id
          from public.timetable_exceptions ex
          where ex.id = any(p_exception_ids)
            and ex.institution_id = p_institution_id
            and ex.type = 'RESCHEDULED'
          union
          select extra_eid
          from pg_catalog.unnest(coalesce(p_extra_entry_ids, '{}'::uuid[])) as t(extra_eid)
          where extra_eid is not null
        )
    )
  order by a.id
  for share;

  -- Validate non-archived parent assignments & scope visibility.
  for v_ex in
    select ex.*
    from public.timetable_exceptions ex
    join public.timetable_entries e on e.id = ex.timetable_entry_id
    where ex.id = any(p_exception_ids)
      and ex.institution_id = p_institution_id
      and ex.type = 'RESCHEDULED'
      and e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
    order by ex.id
  loop
    select * into v_parent
    from public.timetable_entries e
    where e.id = v_ex.timetable_entry_id
      and e.institution_id = v_ex.institution_id;

    select * into v_assignment
    from public.faculty_assignments a
    where a.id = v_parent.faculty_assignment_id
      and a.institution_id = v_ex.institution_id;
    if not found then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if auth.uid() is not null and not public.operational_scope_visible(v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if not public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
  end loop;

  -- Collect distinct sections, faculty, and non-empty rooms from locked parents & exceptions.
  select coalesce(pg_catalog.array_agg(distinct a.section_id), '{}'::uuid[]),
         coalesce(pg_catalog.array_agg(distinct a.faculty_profile_id), '{}'::uuid[])
    into v_section_ids, v_faculty_ids
  from public.faculty_assignments a
  where a.institution_id = p_institution_id
    and a.id in (
      select e.faculty_assignment_id
      from public.timetable_entries e
      where e.institution_id = p_institution_id
        and e.status <> 'ARCHIVED'
        and e.id in (
          select ex.timetable_entry_id
          from public.timetable_exceptions ex
          where ex.id = any(p_exception_ids)
            and ex.institution_id = p_institution_id
            and ex.type = 'RESCHEDULED'
          union
          select extra_eid
          from pg_catalog.unnest(coalesce(p_extra_entry_ids, '{}'::uuid[])) as t(extra_eid)
          where extra_eid is not null
        )
    );

  select coalesce(pg_catalog.array_agg(distinct r.room_name), '{}'::text[])
    into v_rooms
  from (
    select ex.new_room as room_name
    from public.timetable_exceptions ex
    where ex.id = any(p_exception_ids)
      and ex.institution_id = p_institution_id
      and ex.type = 'RESCHEDULED'
      and ex.new_room is not null
      and pg_catalog.btrim(ex.new_room) <> ''
    union all
    select e.room as room_name
    from public.timetable_entries e
    where e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
      and e.id in (
        select ex.timetable_entry_id
        from public.timetable_exceptions ex
        where ex.id = any(p_exception_ids)
          and ex.institution_id = p_institution_id
          and ex.type = 'RESCHEDULED'
        union
        select extra_eid
        from pg_catalog.unnest(coalesce(p_extra_entry_ids, '{}'::uuid[])) as t(extra_eid)
        where extra_eid is not null
      )
      and e.room is not null
      and pg_catalog.btrim(e.room) <> ''
    union all
    select extra_room as room_name
    from pg_catalog.unnest(coalesce(p_extra_rooms, '{}'::text[])) as t(extra_room)
    where extra_room is not null
      and pg_catalog.btrim(extra_room) <> ''
  ) r;

  -- Tiers 2 -> 4: Section asc -> Faculty asc -> Normalized Room asc
  perform public.timetable_acquire_conflict_locks(
    p_institution_id,
    v_section_ids,
    v_faculty_ids,
    v_rooms
  );

  for v_ex in
    select ex.*
    from public.timetable_exceptions ex
    join public.timetable_entries e on e.id = ex.timetable_entry_id
    where ex.id = any(p_exception_ids)
      and ex.institution_id = p_institution_id
      and ex.type = 'RESCHEDULED'
      and e.institution_id = p_institution_id
      and e.status <> 'ARCHIVED'
      and ex.new_start_time is not null
      and ex.new_end_time is not null
    order by ex.id
  loop
    select * into v_parent
    from public.timetable_entries e
    where e.id = v_ex.timetable_entry_id
      and e.institution_id = v_ex.institution_id;

    select * into v_assignment
    from public.faculty_assignments a
    where a.id = v_parent.faculty_assignment_id
      and a.institution_id = v_ex.institution_id;

    v_effective_room := coalesce(
      nullif(pg_catalog.btrim(v_ex.new_room), ''),
      nullif(pg_catalog.btrim(v_parent.room), '')
    );

    -- 1. Published conflicts (PUBLISHED entries + RESCHEDULED exceptions on PUBLISHED parents)
    select exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_ex.institution_id
        and e.status = 'PUBLISHED'
        and e.id <> v_parent.id
        and public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
          or (
            v_parent.status = 'PUBLISHED'
            and v_effective_room is not null
            and e.room is not null and pg_catalog.btrim(e.room) <> ''
            and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(v_effective_room)
          )
        )
        and public.timetable_entries_schedule_overlaps(
          v_parent.id, 'ONE_OFF', null, v_ex.exception_date, v_ex.exception_date, null, v_ex.new_start_time, v_ex.new_end_time,
          e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
        )
    ) or exists (
      select 1
      from public.timetable_exceptions ex
      join public.timetable_entries e on e.id = ex.timetable_entry_id
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_ex.institution_id
        and e.status = 'PUBLISHED'
        and ex.type = 'RESCHEDULED'
        and ex.id <> v_ex.id
        and ex.exception_date = v_ex.exception_date
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
          or (
            v_parent.status = 'PUBLISHED'
            and v_effective_room is not null
            and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
            and pg_catalog.lower(
              coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
            ) = pg_catalog.lower(v_effective_room)
          )
        )
        and public.timetable_times_overlap(v_ex.new_start_time, v_ex.new_end_time, ex.new_start_time, ex.new_end_time)
    ) into v_pub_conflict;

    if v_pub_conflict then
      if v_parent.status = 'DRAFT' then
        raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
      end if;
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
    end if;

    -- 2. Draft conflicts (DRAFT entries + RESCHEDULED exceptions on DRAFT parents)
    select exists (
      select 1
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_ex.institution_id
        and e.status = 'DRAFT'
        and e.id <> v_parent.id
        and public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
        )
        and public.timetable_entries_schedule_overlaps(
          v_parent.id, 'ONE_OFF', null, v_ex.exception_date, v_ex.exception_date, null, v_ex.new_start_time, v_ex.new_end_time,
          e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
        )
    ) or exists (
      select 1
      from public.timetable_exceptions ex
      join public.timetable_entries e on e.id = ex.timetable_entry_id
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_ex.institution_id
        and e.status = 'DRAFT'
        and ex.type = 'RESCHEDULED'
        and ex.id <> v_ex.id
        and ex.exception_date = v_ex.exception_date
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and public.timetable_scopes_compatible(v_ex.institution_id, v_ex.scope_id, e.scope_id)
        and (
          a.section_id = v_assignment.section_id
          or a.faculty_profile_id = v_assignment.faculty_profile_id
        )
        and public.timetable_times_overlap(v_ex.new_start_time, v_ex.new_end_time, ex.new_start_time, ex.new_end_time)
    ) into v_draft_conflict;

    if v_draft_conflict then
      raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
    end if;
  end loop;
end;
$$;

revoke all on function public.timetable_validate_exception_ids(uuid, uuid[], uuid[], text[]) from public, anon, authenticated;

-- Trigger 2A (statement-level AFTER INSERT): protects RESCHEDULED exceptions on insert.
create or replace function public.timetable_exceptions_insert_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch record;
begin
  for v_batch in
    select n.institution_id,
           pg_catalog.array_agg(n.id order by n.id) as exception_ids
    from new_rows n
    where n.type = 'RESCHEDULED'
    group by n.institution_id
    order by n.institution_id
  loop
    perform public.timetable_validate_exception_ids(
      v_batch.institution_id,
      v_batch.exception_ids,
      null,
      null
    );
  end loop;

  return null;
end;
$$;

revoke all on function public.timetable_exceptions_insert_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_exceptions_insert_conflict_guard on public.timetable_exceptions;
create trigger zz_timetable_exceptions_insert_conflict_guard
after insert on public.timetable_exceptions
referencing new table as new_rows
for each statement execute function public.timetable_exceptions_insert_conflict_guard();

-- Trigger 2B (statement-level AFTER UPDATE): protects RESCHEDULED exceptions on update.
create or replace function public.timetable_exceptions_update_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch record;
begin
  for v_batch in
    select n.institution_id,
           pg_catalog.array_agg(n.id order by n.id) as exception_ids,
           coalesce(
             pg_catalog.array_agg(distinct o.timetable_entry_id) filter (
               where o.timetable_entry_id is distinct from n.timetable_entry_id
             ),
             '{}'::uuid[]
           ) as extra_entry_ids,
           coalesce(
             pg_catalog.array_agg(distinct o.new_room) filter (
               where o.new_room is distinct from n.new_room
                 and o.new_room is not null
                 and pg_catalog.btrim(o.new_room) <> ''
             ),
             '{}'::text[]
           ) as extra_rooms
    from new_rows n
    join old_rows o on o.id = n.id
    where n.type = 'RESCHEDULED'
      and (
        n.type is distinct from o.type
        or n.timetable_entry_id is distinct from o.timetable_entry_id
        or n.exception_date is distinct from o.exception_date
        or n.new_start_time is distinct from o.new_start_time
        or n.new_end_time is distinct from o.new_end_time
        or n.new_room is distinct from o.new_room
        or n.scope_id is distinct from o.scope_id
        or n.institution_id is distinct from o.institution_id
      )
    group by n.institution_id
    order by n.institution_id
  loop
    perform public.timetable_validate_exception_ids(
      v_batch.institution_id,
      v_batch.exception_ids,
      v_batch.extra_entry_ids,
      v_batch.extra_rooms
    );
  end loop;

  return null;
end;
$$;

revoke all on function public.timetable_exceptions_update_conflict_guard() from public, anon, authenticated;

drop trigger if exists zz_timetable_exceptions_update_conflict_guard on public.timetable_exceptions;
create trigger zz_timetable_exceptions_update_conflict_guard
after update on public.timetable_exceptions
referencing old table as old_rows new table as new_rows
for each statement execute function public.timetable_exceptions_update_conflict_guard();

-- Trigger 3 (statement-level AFTER UPDATE): protects active timetable_entries and RESCHEDULED exceptions
-- when a faculty_assignment is remapped across faculty, section, status, or scope.
-- Because PostgreSQL already holds Tier 1 locks on the updated faculty_assignments rows, this acquires
-- Tiers 2 -> 4 (sections -> faculty -> rooms) once per institution in sorted order, then validates
-- symmetrically against both DRAFT and PUBLISHED entries & RESCHEDULED exceptions.
create or replace function public.faculty_assignments_timetable_conflict_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch record;
  v_section_ids uuid[];
  v_faculty_ids uuid[];
  v_rooms text[];
  v_entry record;
  v_ex record;
  v_effective_room text;
begin
  for v_batch in
    select n.institution_id,
           pg_catalog.array_agg(distinct n.id order by n.id) as assignment_ids,
           pg_catalog.array_agg(distinct s_id) as section_ids,
           pg_catalog.array_agg(distinct f_id) as faculty_ids
    from new_rows n
    join old_rows o on o.id = n.id
    cross join lateral pg_catalog.unnest(array[o.section_id, n.section_id]) as sec_list(s_id)
    cross join lateral pg_catalog.unnest(array[o.faculty_profile_id, n.faculty_profile_id]) as fac_list(f_id)
    where n.status = 'ACTIVE'
      and (
        n.faculty_profile_id is distinct from o.faculty_profile_id
        or n.section_id is distinct from o.section_id
        or n.status is distinct from o.status
        or n.scope_id is distinct from o.scope_id
      )
      and exists (
        select 1
        from public.timetable_entries e
        where e.faculty_assignment_id = n.id
          and e.institution_id = n.institution_id
          and e.status in ('DRAFT', 'PUBLISHED')
      )
    group by n.institution_id
    order by n.institution_id
  loop
    v_section_ids := v_batch.section_ids;
    v_faculty_ids := v_batch.faculty_ids;

    select coalesce(pg_catalog.array_agg(distinct r.room_name), '{}'::text[])
      into v_rooms
    from (
      select e.room as room_name
      from public.timetable_entries e
      where e.institution_id = v_batch.institution_id
        and e.faculty_assignment_id = any(v_batch.assignment_ids)
        and e.status in ('DRAFT', 'PUBLISHED')
        and e.room is not null
        and pg_catalog.btrim(e.room) <> ''
      union all
      select ex.new_room as room_name
      from public.timetable_exceptions ex
      join public.timetable_entries e on e.id = ex.timetable_entry_id
      where e.institution_id = v_batch.institution_id
        and e.faculty_assignment_id = any(v_batch.assignment_ids)
        and e.status in ('DRAFT', 'PUBLISHED')
        and ex.type = 'RESCHEDULED'
        and ex.new_room is not null
        and pg_catalog.btrim(ex.new_room) <> ''
    ) r;

    -- Tiers 2 -> 4 (Tier 1 row locks on faculty_assignments are already held by UPDATE).
    perform public.timetable_acquire_conflict_locks(
      v_batch.institution_id,
      v_section_ids,
      v_faculty_ids,
      v_rooms
    );

    -- Check all active entries owned by the remapped assignment(s).
    for v_entry in
      select e.*,
             a.section_id as assign_section_id,
             a.faculty_profile_id as assign_faculty_id,
             a.scope_id as assign_scope_id
      from public.timetable_entries e
      join public.faculty_assignments a on a.id = e.faculty_assignment_id
      where e.institution_id = v_batch.institution_id
        and e.faculty_assignment_id = any(v_batch.assignment_ids)
        and e.status in ('DRAFT', 'PUBLISHED')
      order by e.id
    loop
      if not public.timetable_scopes_compatible(v_batch.institution_id, v_entry.scope_id, v_entry.assign_scope_id) then
        raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
      end if;

      if exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.institution_id = v_batch.institution_id
          and e.status in ('DRAFT', 'PUBLISHED')
          and e.id <> v_entry.id
          and a.id <> v_entry.faculty_assignment_id
          and public.timetable_scopes_compatible(v_batch.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_entry.assign_section_id
            or a.faculty_profile_id = v_entry.assign_faculty_id
            or (
              v_entry.status = 'PUBLISHED'
              and e.status = 'PUBLISHED'
              and v_entry.room is not null and pg_catalog.btrim(v_entry.room) <> ''
              and e.room is not null and pg_catalog.btrim(e.room) <> ''
              and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(pg_catalog.btrim(v_entry.room))
            )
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
        where e.institution_id = v_batch.institution_id
          and e.status in ('DRAFT', 'PUBLISHED')
          and ex.type = 'RESCHEDULED'
          and ex.new_start_time is not null
          and ex.new_end_time is not null
          and e.id <> v_entry.id
          and a.id <> v_entry.faculty_assignment_id
          and public.timetable_scopes_compatible(v_batch.institution_id, v_entry.scope_id, e.scope_id)
          and (
            a.section_id = v_entry.assign_section_id
            or a.faculty_profile_id = v_entry.assign_faculty_id
            or (
              v_entry.status = 'PUBLISHED'
              and e.status = 'PUBLISHED'
              and v_entry.room is not null and pg_catalog.btrim(v_entry.room) <> ''
              and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
              and pg_catalog.lower(
                coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
              ) = pg_catalog.lower(pg_catalog.btrim(v_entry.room))
            )
          )
          and public.timetable_entries_schedule_overlaps(
            v_entry.id, v_entry.schedule_type, v_entry.day_of_week, v_entry.specific_date, v_entry.effective_from, v_entry.effective_to, v_entry.start_time, v_entry.end_time,
            e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
          )
      ) then
        raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
      end if;

      -- Check RESCHEDULED exceptions belonging to v_entry against other DRAFT/PUBLISHED entries and RESCHEDULED exceptions.
      for v_ex in
        select ex.*
        from public.timetable_exceptions ex
        where ex.timetable_entry_id = v_entry.id
          and ex.institution_id = v_batch.institution_id
          and ex.type = 'RESCHEDULED'
          and ex.new_start_time is not null
          and ex.new_end_time is not null
        order by ex.id
      loop
        v_effective_room := coalesce(
          nullif(pg_catalog.btrim(v_ex.new_room), ''),
          nullif(pg_catalog.btrim(v_entry.room), '')
        );

        if exists (
          select 1
          from public.timetable_entries e
          join public.faculty_assignments a on a.id = e.faculty_assignment_id
          where e.institution_id = v_batch.institution_id
            and e.status in ('DRAFT', 'PUBLISHED')
            and e.id <> v_entry.id
            and a.id <> v_entry.faculty_assignment_id
            and public.timetable_scopes_compatible(v_batch.institution_id, v_entry.scope_id, e.scope_id)
            and (
              a.section_id = v_entry.assign_section_id
              or a.faculty_profile_id = v_entry.assign_faculty_id
              or (
                v_entry.status = 'PUBLISHED'
                and e.status = 'PUBLISHED'
                and v_effective_room is not null
                and e.room is not null and pg_catalog.btrim(e.room) <> ''
                and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(v_effective_room)
              )
            )
            and public.timetable_entries_schedule_overlaps(
              v_entry.id, 'ONE_OFF', null, v_ex.exception_date, v_ex.exception_date, null, v_ex.new_start_time, v_ex.new_end_time,
              e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
            )
        ) or exists (
          select 1
          from public.timetable_exceptions ex
          join public.timetable_entries e on e.id = ex.timetable_entry_id
          join public.faculty_assignments a on a.id = e.faculty_assignment_id
          where e.institution_id = v_batch.institution_id
            and e.status in ('DRAFT', 'PUBLISHED')
            and ex.type = 'RESCHEDULED'
            and ex.id <> v_ex.id
            and e.id <> v_entry.id
            and a.id <> v_entry.faculty_assignment_id
            and ex.exception_date = v_ex.exception_date
            and ex.new_start_time is not null
            and ex.new_end_time is not null
            and public.timetable_scopes_compatible(v_batch.institution_id, v_entry.scope_id, e.scope_id)
            and (
              a.section_id = v_entry.assign_section_id
              or a.faculty_profile_id = v_entry.assign_faculty_id
              or (
                v_entry.status = 'PUBLISHED'
                and e.status = 'PUBLISHED'
                and v_effective_room is not null
                and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
                and pg_catalog.lower(
                  coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
                ) = pg_catalog.lower(v_effective_room)
              )
            )
            and public.timetable_times_overlap(v_ex.new_start_time, v_ex.new_end_time, ex.new_start_time, ex.new_end_time)
        ) then
          raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
        end if;
      end loop;
    end loop;
  end loop;

  return null;
end;
$$;

revoke all on function public.faculty_assignments_timetable_conflict_guard() from public, anon, authenticated;

-- PostgreSQL transition tables cannot be paired with UPDATE OF column lists; column filtering is handled inside the trigger function.
create trigger zz_faculty_assignments_timetable_conflict_guard
after update on public.faculty_assignments
referencing old table as old_rows new table as new_rows
for each statement execute function public.faculty_assignments_timetable_conflict_guard();

-- Atomic, scope-isolated batch draft save RPC.
-- Authorizes actor role, institution, operational scope, and campus/coordinator scope BEFORE
-- accessing or locking faculty_assignments, then acquires sorted FOR SHARE locks (Tier 1)
-- on authorized rows, revalidates authorization and assignment state, and acquires Tiers 2 -> 4
-- advisory locks (sections -> faculty -> rooms) before checking PUBLISHED/DRAFT/RESCHEDULED conflicts.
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
  v_is_admin boolean := false;
  v_is_coordinator boolean := false;
  v_change jsonb;
  v_assignment public.faculty_assignments%rowtype;
  v_requested_ids uuid[] := '{}';
  v_locked_id uuid;
  v_locked_ids uuid[] := '{}';
  v_ids uuid[] := '{}';
  v_faculty_ids uuid[] := '{}';
  v_entry public.timetable_entries%rowtype;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_is_admin := public.is_academic_admin();
  v_is_coordinator := public.is_faculty_coordinator();
  if not v_is_admin and not v_is_coordinator then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_actor_scope := public.current_app_user_default_scope_id();
  if not public.operational_scope_visible(v_actor_scope) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if p_section_id is null or pg_catalog.jsonb_typeof(p_changes) <> 'array' then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  if v_is_admin and not public.academic_enrolment_section_campus_visible(p_section_id) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
  loop
    v_count := v_count + 1;
    if (v_change->>'endTime')::time <= (v_change->>'startTime')::time
      or (v_change->>'dayOfWeek')::smallint < 1
      or (v_change->>'dayOfWeek')::smallint > 7 then
      raise exception 'TIMETABLE_VALIDATION';
    end if;
    v_requested_ids := pg_catalog.array_append(v_requested_ids, (v_change->>'facultyAssignmentId')::uuid);
  end loop;

  if v_count < 1 or v_count > 40 then
    raise exception 'TIMETABLE_VALIDATION';
  end if;

  -- Tier 1: Lock ONLY authorized faculty_assignments rows FOR SHARE in ascending id order.
  for v_locked_id in
    select a.id
    from public.faculty_assignments a
    where a.institution_id = v_institution
      and a.id = any(v_requested_ids)
      and public.operational_scope_visible(a.scope_id)
      and public.timetable_scopes_compatible(v_institution, v_actor_scope, a.scope_id)
      and (
        (v_is_admin and public.academic_enrolment_section_campus_visible(a.section_id))
        or (
          not v_is_admin
          and public.coordinator_has_scope(
            a.programme_id,
            a.batch_id,
            a.semester_id,
            a.section_id
          )
        )
      )
    order by a.id
    for share
  loop
    v_locked_ids := pg_catalog.array_append(v_locked_ids, v_locked_id);
  end loop;

  -- Revalidate authorization FIRST (uniform TIMETABLE_FORBIDDEN for missing or inaccessible rows),
  -- then validate assignment state once authorization is confirmed.
  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
  loop
    select * into v_assignment
    from public.faculty_assignments
    where id = (v_change->>'facultyAssignmentId')::uuid
      and institution_id = v_institution;

    if not found
       or not (v_assignment.id = any(v_locked_ids))
       or not public.operational_scope_visible(v_assignment.scope_id)
       or not public.timetable_scopes_compatible(v_institution, v_actor_scope, v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if v_is_admin then
      if not public.academic_enrolment_section_campus_visible(v_assignment.section_id) then
        raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
      end if;
    elsif not public.coordinator_has_scope(
      v_assignment.programme_id,
      v_assignment.batch_id,
      v_assignment.semester_id,
      v_assignment.section_id
    ) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    if v_assignment.status <> 'ACTIVE'
      or v_assignment.section_id <> p_section_id
      or v_assignment.subject_id is null then
      raise exception 'TIMETABLE_VALIDATION';
    end if;

    v_faculty_ids := pg_catalog.array_append(v_faculty_ids, v_assignment.faculty_profile_id);
    v_ids := pg_catalog.array_append(v_ids, v_assignment.id);
  end loop;

  -- Tiers 2 -> 4: Section asc -> Faculty asc -> Rooms (none for room-less weekly drafts)
  perform public.timetable_acquire_conflict_locks(
    v_institution,
    array[p_section_id],
    v_faculty_ids,
    null::text[]
  );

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
    ) or exists (
      select 1
      from public.timetable_exceptions ex
      join public.timetable_entries entry on entry.id = ex.timetable_entry_id
      join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
      join public.faculty_assignments proposed
        on proposed.id = (v_change->>'facultyAssignmentId')::uuid
      where entry.institution_id = v_institution
        and entry.status = 'DRAFT'
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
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
          'ONE_OFF',
          null,
          ex.exception_date,
          ex.exception_date,
          null,
          ex.new_start_time,
          ex.new_end_time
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
  'Inserts weekly timetable drafts atomically under Tier 1 faculty_assignments FOR SHARE locks followed by deterministic section/faculty/room advisory locks, strict REAL/TEST scope isolation, and campus/coordinator authorization.';

-- =============================================================================
-- COMPLETE SELF-CONTAINED ROLLBACK PROCEDURE (uncomment lines below to roll back)
-- Note: save_timetable_draft_batch(uuid, jsonb) did NOT exist pre-migration on
-- QA (wfjfqrhrvfxhtehipnwv) or Production (ulfpefapjpglqrqbmgxp). If an environment
-- had 20261112183000_timetable_draft_batch.sql previously applied, re-apply that
-- function body after running this rollback instead of leaving it dropped.
-- =============================================================================
-- begin;
--
-- drop trigger if exists zz_faculty_assignments_timetable_conflict_guard on public.faculty_assignments;
-- drop trigger if exists zz_timetable_exceptions_update_conflict_guard on public.timetable_exceptions;
-- drop trigger if exists zz_timetable_exceptions_insert_conflict_guard on public.timetable_exceptions;
-- drop trigger if exists zz_timetable_entries_update_conflict_guard on public.timetable_entries;
-- drop trigger if exists zz_timetable_entries_insert_conflict_guard on public.timetable_entries;
-- drop trigger if exists zz_timetable_exceptions_conflict_guard on public.timetable_exceptions;
-- drop trigger if exists zz_timetable_entries_conflict_guard on public.timetable_entries;
--
-- drop function if exists public.faculty_assignments_timetable_conflict_guard();
-- drop function if exists public.timetable_exceptions_update_conflict_guard();
-- drop function if exists public.timetable_exceptions_insert_conflict_guard();
-- drop function if exists public.timetable_validate_exception_ids(uuid, uuid[], uuid[], text[]);
-- drop function if exists public.timetable_exceptions_enforce_conflict_guard();
-- drop function if exists public.timetable_entries_update_conflict_guard();
-- drop function if exists public.timetable_entries_insert_conflict_guard();
-- drop function if exists public.timetable_validate_entry_ids(uuid, uuid[], uuid[], text[]);
-- drop function if exists public.timetable_entries_enforce_conflict_guard();
-- drop function if exists public.save_timetable_draft_batch(uuid, jsonb);
-- drop function if exists public.timetable_entries_schedule_overlaps(uuid, text, smallint, date, date, date, time, time, uuid, text, smallint, date, date, date, time, time);
-- drop function if exists public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[], text[]);
-- drop function if exists public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[]);
-- drop function if exists public.timetable_scopes_compatible(uuid, uuid, uuid);
-- drop index if exists public.timetable_exceptions_rescheduled_date_idx;
--
-- -- Restore exact pre-migration public.timetable_core_publish_conflict definition
-- -- (originally defined in 20260912250000_atomic_timetable_notifications.sql):
-- create or replace function public.timetable_core_publish_conflict(
--   p_entry_id uuid,
--   p_assignment_id uuid,
--   p_schedule_type text,
--   p_day_of_week smallint,
--   p_specific_date date,
--   p_effective_from date,
--   p_effective_to date,
--   p_start_time time,
--   p_end_time time,
--   p_room text
-- )
-- returns boolean
-- language plpgsql
-- stable
-- security definer
-- set search_path = public
-- as $$
-- declare
--   v_faculty uuid;
--   v_section uuid;
--   v_institution uuid;
-- begin
--   v_institution := public.current_app_user_institution_id();
--   select a.faculty_profile_id, a.section_id
--     into v_faculty, v_section
--   from public.faculty_assignments a
--   where a.id = p_assignment_id
--     and a.institution_id = v_institution;
--   if v_faculty is null then
--     raise exception 'TIMETABLE_FORBIDDEN';
--   end if;
--
--   return exists (
--     select 1
--     from public.timetable_entries e
--     join public.faculty_assignments a on a.id = e.faculty_assignment_id
--     where e.institution_id = v_institution
--       and e.status = 'PUBLISHED'
--       and e.id is distinct from p_entry_id
--       and (
--         a.faculty_profile_id = v_faculty
--         or a.section_id = v_section
--         or (
--           p_room is not null and btrim(p_room) <> ''
--           and e.room is not null and btrim(e.room) <> ''
--           and lower(btrim(e.room)) = lower(btrim(p_room))
--         )
--       )
--       and public.timetable_times_overlap(p_start_time, p_end_time, e.start_time, e.end_time)
--       and (
--         (
--           p_schedule_type = 'WEEKLY' and e.schedule_type = 'WEEKLY'
--           and p_day_of_week is not distinct from e.day_of_week
--           and p_effective_from <= coalesce(e.effective_to, p_effective_from)
--           and e.effective_from <= coalesce(p_effective_to, e.effective_from)
--         )
--         or (
--           p_schedule_type = 'ONE_OFF' and e.schedule_type = 'ONE_OFF'
--           and p_specific_date is not distinct from e.specific_date
--         )
--         or (
--           p_schedule_type = 'ONE_OFF' and e.schedule_type = 'WEEKLY'
--           and extract(isodow from p_specific_date)::smallint = e.day_of_week
--           and p_specific_date >= e.effective_from
--           and (e.effective_to is null or p_specific_date <= e.effective_to)
--         )
--         or (
--           p_schedule_type = 'WEEKLY' and e.schedule_type = 'ONE_OFF'
--           and extract(isodow from e.specific_date)::smallint = p_day_of_week
--           and e.specific_date >= p_effective_from
--           and (p_effective_to is null or e.specific_date <= p_effective_to)
--         )
--       )
--   );
-- end;
-- $$;
--
-- -- Adjust owner if pre-migration pg_proc.proowner differed in your environment:
-- alter function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
--   owner to postgres;
--
-- revoke all on function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
--   from public, anon, authenticated;
--
-- -- Post-rollback dependency & privilege verification:
-- do $$
-- begin
--   if to_regprocedure('public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)') is null
--      or to_regprocedure('public.publish_timetable_with_notifications(uuid, integer)') is null
--      or to_regprocedure('public.update_published_timetable_with_notifications(uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text)') is null
--      or to_regprocedure('public.reschedule_timetable_occurrence_with_notifications(uuid, date, time, time, text, text, integer)') is null then
--     raise exception 'Post-rollback verification failed: required timetable function missing';
--   end if;
--
--   if pg_catalog.has_function_privilege('anon', 'public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)', 'EXECUTE')
--      or pg_catalog.has_function_privilege('authenticated', 'public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)', 'EXECUTE') then
--     raise exception 'Post-rollback verification failed: timetable_core_publish_conflict execute privilege leaked';
--   end if;
--
--   if not pg_catalog.has_function_privilege('authenticated', 'public.publish_timetable_with_notifications(uuid, integer)', 'EXECUTE')
--      or not pg_catalog.has_function_privilege('authenticated', 'public.update_published_timetable_with_notifications(uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text)', 'EXECUTE')
--      or not pg_catalog.has_function_privilege('authenticated', 'public.reschedule_timetable_occurrence_with_notifications(uuid, date, time, time, text, text, integer)', 'EXECUTE') then
--     raise exception 'Post-rollback verification failed: dependent notification RPC lost authenticated execute grant';
--   end if;
-- end $$;
--
-- commit;
