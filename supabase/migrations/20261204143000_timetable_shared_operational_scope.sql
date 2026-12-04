-- ISSM College OS
-- Additive forward migration: Shared Operational Scope Authorization & Direct-Insert Inheritance.
-- Depends on:
--   - 20261116220000_operational_scope_guard.sql (actor_belongs_to_scope, operational_scope_visible,
--     current_app_user_data_class, current_app_user_default_scope_id, timetable_entries_scope_assign_guard)
--   - 20261204120000_timetable_concurrency_and_scope_hardening.sql (QA ledger 20261204080405)
-- Does NOT modify 20261204120000_timetable_concurrency_and_scope_hardening.sql.
-- Allows TEST actors belonging to an authorized shared TEST scope (via data_scope_memberships /
-- operational_scope_visible) to allocate, publish-check, and direct-insert timetable entries and
-- exceptions in that shared scope while preserving strict isolation from unrelated TEST scopes & REAL data.

do $$
begin
  if to_regclass('public.timetable_entries') is null
     or to_regclass('public.timetable_exceptions') is null
     or to_regclass('public.faculty_assignments') is null
     or to_regclass('public.data_scopes') is null
     or to_regprocedure('public.operational_scope_visible(uuid)') is null
     or to_regprocedure('public.actor_belongs_to_scope(uuid)') is null
     or to_regprocedure('public.current_app_user_data_class()') is null
     or to_regprocedure('public.current_app_user_default_scope_id()') is null
     or to_regprocedure('public.timetable_scopes_compatible(uuid, uuid, uuid)') is null
     or to_regprocedure('public.timetable_acquire_conflict_locks(uuid, uuid[], uuid[], text[])') is null
     or to_regprocedure('public.timetable_entries_schedule_overlaps(uuid, text, smallint, date, date, date, time, time, uuid, text, smallint, date, date, date, time, time)') is null
     or to_regprocedure('public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)') is null
     or to_regprocedure('public.save_timetable_draft_batch(uuid, jsonb)') is null then
    raise exception 'timetable shared operational scope migration requires operational scope guard and timetable concurrency hardening migrations';
  end if;
end $$;

-- Internal helper: resolve effective write/check scope_id from an authorized parent scope_id.
-- Rejects cross-class or non-member scopes fail-closed while preserving unrelated TEST-to-TEST isolation.
create or replace function public.timetable_resolve_effective_scope(
  p_institution_id uuid,
  p_parent_scope_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_class text;
  v_default_scope uuid;
begin
  if p_institution_id is null then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  if not public.operational_scope_visible(p_parent_scope_id) then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');
  v_default_scope := public.current_app_user_default_scope_id();

  if v_actor_class = 'TEST' then
    if p_parent_scope_id is null or not public.actor_belongs_to_scope(p_parent_scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
    return p_parent_scope_id;
  elsif v_actor_class = 'REAL' then
    if (v_default_scope is not null and not public.operational_scope_visible(v_default_scope))
       or not public.timetable_scopes_compatible(p_institution_id, v_default_scope, p_parent_scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
    return v_default_scope;
  else
    if not public.timetable_scopes_compatible(p_institution_id, null::uuid, p_parent_scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;
    return null::uuid;
  end if;
end;
$$;

revoke all on function public.timetable_resolve_effective_scope(uuid, uuid) from public, anon, authenticated;

-- Direct authenticated INSERT inheritance on public.timetable_entries:
-- Fires alphabetically BEFORE timetable_entries_scope_assign_guard so a TEST actor creating a
-- row directly without an explicit scope_id inherits the authorized shared assignment scope_id
-- (when operational_scope_visible AND actor_belongs_to_scope both hold), rather than falling back
-- to their private personal TEST scope_id.
create or replace function public.timetable_entries_inherit_assignment_scope()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_assignment_scope uuid;
begin
  if auth.uid() is null
     or new.scope_id is not null
     or coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST' then
    return new;
  end if;

  select a.scope_id
    into v_assignment_scope
  from public.faculty_assignments a
  where a.id = new.faculty_assignment_id
    and a.institution_id = new.institution_id;

  if found
     and v_assignment_scope is not null
     and public.operational_scope_visible(v_assignment_scope)
     and public.actor_belongs_to_scope(v_assignment_scope) then
    new.scope_id := v_assignment_scope;
  end if;

  return new;
end;
$$;

revoke all on function public.timetable_entries_inherit_assignment_scope() from public, anon, authenticated;

drop trigger if exists aa_timetable_entries_inherit_scope on public.timetable_entries;
create trigger aa_timetable_entries_inherit_scope
before insert on public.timetable_entries
for each row execute function public.timetable_entries_inherit_assignment_scope();

-- Direct authenticated INSERT inheritance on public.timetable_exceptions:
-- Fires alphabetically BEFORE timetable_exceptions_scope_assign_guard so a TEST actor creating an
-- exception without an explicit scope_id inherits the authorized shared parent entry scope_id.
create or replace function public.timetable_exceptions_inherit_parent_scope()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_parent_scope uuid;
begin
  if auth.uid() is null
     or new.scope_id is not null
     or coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST' then
    return new;
  end if;

  select e.scope_id
    into v_parent_scope
  from public.timetable_entries e
  where e.id = new.timetable_entry_id
    and e.institution_id = new.institution_id;

  if found
     and v_parent_scope is not null
     and public.operational_scope_visible(v_parent_scope)
     and public.actor_belongs_to_scope(v_parent_scope) then
    new.scope_id := v_parent_scope;
  end if;

  return new;
end;
$$;

revoke all on function public.timetable_exceptions_inherit_parent_scope() from public, anon, authenticated;

drop trigger if exists aa_timetable_exceptions_inherit_scope on public.timetable_exceptions;
create trigger aa_timetable_exceptions_inherit_scope
before insert on public.timetable_exceptions
for each row execute function public.timetable_exceptions_inherit_parent_scope();

-- Update timetable_core_publish_conflict to evaluate collisions against the resolved effective scope
-- (preserving shared TEST memberships while keeping unrelated TEST scopes and REAL data isolated).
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
  v_effective_scope uuid;
begin
  v_institution := public.current_app_user_institution_id();

  select a.faculty_profile_id, a.section_id, a.scope_id
    into v_faculty, v_section, v_assignment_scope
  from public.faculty_assignments a
  where a.id = p_assignment_id
    and a.institution_id = v_institution
    and public.operational_scope_visible(a.scope_id);
  if v_faculty is null then
    raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
  end if;

  v_effective_scope := public.timetable_resolve_effective_scope(v_institution, v_assignment_scope);

  if exists (
    select 1
    from public.timetable_entries e
    join public.faculty_assignments a on a.id = e.faculty_assignment_id
    where e.institution_id = v_institution
      and e.status = 'PUBLISHED'
      and e.id is distinct from p_entry_id
      and public.timetable_scopes_compatible(v_institution, v_effective_scope, e.scope_id)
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
      and public.timetable_scopes_compatible(v_institution, v_effective_scope, e.scope_id)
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

-- Update save_timetable_draft_batch to support authorized shared TEST scopes via operational_scope_visible
-- and actor_belongs_to_scope while keeping pre-access role/institution/campus checks and strict isolation.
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
  v_actor_class text;
  v_entry_scope uuid;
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

  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');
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
      and (
        (
          v_actor_class = 'TEST'
          and a.scope_id is not null
          and public.actor_belongs_to_scope(a.scope_id)
        )
        or (
          v_actor_class <> 'TEST'
          and public.timetable_scopes_compatible(v_institution, v_actor_scope, a.scope_id)
        )
      )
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
  -- then resolve effective scope and validate assignment state once authorization is confirmed.
  for v_change in
    select value from pg_catalog.jsonb_array_elements(p_changes)
  loop
    select * into v_assignment
    from public.faculty_assignments
    where id = (v_change->>'facultyAssignmentId')::uuid
      and institution_id = v_institution;

    if not found
       or not (v_assignment.id = any(v_locked_ids))
       or not public.operational_scope_visible(v_assignment.scope_id) then
      raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
    end if;

    v_entry_scope := public.timetable_resolve_effective_scope(v_institution, v_assignment.scope_id);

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
    select * into v_assignment
    from public.faculty_assignments
    where id = (v_change->>'facultyAssignmentId')::uuid
      and institution_id = v_institution;
    v_entry_scope := public.timetable_resolve_effective_scope(v_institution, v_assignment.scope_id);

    if public.timetable_core_publish_conflict(
      null,
      v_assignment.id,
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
      where entry.institution_id = v_institution
        and entry.status = 'DRAFT'
        and public.timetable_scopes_compatible(v_institution, v_entry_scope, entry.scope_id)
        and (
          assignment.section_id = p_section_id
          or assignment.faculty_profile_id = v_assignment.faculty_profile_id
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
      where entry.institution_id = v_institution
        and entry.status = 'DRAFT'
        and ex.type = 'RESCHEDULED'
        and ex.new_start_time is not null
        and ex.new_end_time is not null
        and public.timetable_scopes_compatible(v_institution, v_entry_scope, entry.scope_id)
        and (
          assignment.section_id = p_section_id
          or assignment.faculty_profile_id = v_assignment.faculty_profile_id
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
    select * into v_assignment
    from public.faculty_assignments
    where id = (v_change->>'facultyAssignmentId')::uuid
      and institution_id = v_institution;
    v_entry_scope := public.timetable_resolve_effective_scope(v_institution, v_assignment.scope_id);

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
      v_assignment.id,
      'WEEKLY',
      (v_change->>'dayOfWeek')::smallint,
      (v_change->>'effectiveFrom')::date,
      (v_change->>'startTime')::time,
      (v_change->>'endTime')::time,
      'DRAFT',
      1,
      v_entry_scope,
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
  'Authorizes role/institution/campus/coordinator/operational scope BEFORE locking faculty_assignments, resolves authorized shared TEST or REAL scope_id cleanly, acquires deterministic section/faculty/room advisory locks, and inserts weekly drafts atomically.';

-- =============================================================================
-- COMPLETE SELF-CONTAINED ROLLBACK PROCEDURE (uncomment lines below to roll back
-- to commit 0e5bfcad / 20261204120000_timetable_concurrency_and_scope_hardening.sql)
-- =============================================================================
-- begin;
--
-- drop trigger if exists aa_timetable_exceptions_inherit_scope on public.timetable_exceptions;
-- drop trigger if exists aa_timetable_entries_inherit_scope on public.timetable_entries;
-- drop function if exists public.timetable_exceptions_inherit_parent_scope();
-- drop function if exists public.timetable_entries_inherit_assignment_scope();
-- drop function if exists public.timetable_resolve_effective_scope(uuid, uuid);
--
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
-- set search_path = pg_catalog, public
-- as $$
-- declare
--   v_faculty uuid;
--   v_section uuid;
--   v_institution uuid;
--   v_assignment_scope uuid;
--   v_actor_scope uuid;
-- begin
--   v_institution := public.current_app_user_institution_id();
--   v_actor_scope := public.current_app_user_default_scope_id();
--
--   select a.faculty_profile_id, a.section_id, a.scope_id
--     into v_faculty, v_section, v_assignment_scope
--   from public.faculty_assignments a
--   where a.id = p_assignment_id
--     and a.institution_id = v_institution
--     and public.operational_scope_visible(a.scope_id);
--   if v_faculty is null then
--     raise exception 'TIMETABLE_FORBIDDEN';
--   end if;
--
--   if not public.timetable_scopes_compatible(v_institution, v_actor_scope, v_assignment_scope) then
--     raise exception 'TIMETABLE_FORBIDDEN';
--   end if;
--
--   if exists (
--     select 1
--     from public.timetable_entries e
--     join public.faculty_assignments a on a.id = e.faculty_assignment_id
--     where e.institution_id = v_institution
--       and e.status = 'PUBLISHED'
--       and e.id is distinct from p_entry_id
--       and public.timetable_scopes_compatible(v_institution, v_actor_scope, e.scope_id)
--       and (
--         a.faculty_profile_id = v_faculty
--         or a.section_id = v_section
--         or (
--           p_room is not null and pg_catalog.btrim(p_room) <> ''
--           and e.room is not null and pg_catalog.btrim(e.room) <> ''
--           and pg_catalog.lower(pg_catalog.btrim(e.room)) = pg_catalog.lower(pg_catalog.btrim(p_room))
--         )
--       )
--       and public.timetable_entries_schedule_overlaps(
--         p_entry_id, p_schedule_type, p_day_of_week, p_specific_date, p_effective_from, p_effective_to, p_start_time, p_end_time,
--         e.id, e.schedule_type, e.day_of_week, e.specific_date, e.effective_from, e.effective_to, e.start_time, e.end_time
--       )
--   ) then
--     return true;
--   end if;
--
--   if exists (
--     select 1
--     from public.timetable_exceptions ex
--     join public.timetable_entries e on e.id = ex.timetable_entry_id
--     join public.faculty_assignments a on a.id = e.faculty_assignment_id
--     where e.institution_id = v_institution
--       and e.status = 'PUBLISHED'
--       and ex.type = 'RESCHEDULED'
--       and ex.new_start_time is not null
--       and ex.new_end_time is not null
--       and e.id is distinct from p_entry_id
--       and public.timetable_scopes_compatible(v_institution, v_actor_scope, e.scope_id)
--       and (
--         a.faculty_profile_id = v_faculty
--         or a.section_id = v_section
--         or (
--           p_room is not null and pg_catalog.btrim(p_room) <> ''
--           and coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), '')) is not null
--           and pg_catalog.lower(
--             coalesce(nullif(pg_catalog.btrim(ex.new_room), ''), nullif(pg_catalog.btrim(e.room), ''))
--           ) = pg_catalog.lower(pg_catalog.btrim(p_room))
--         )
--       )
--       and public.timetable_entries_schedule_overlaps(
--         p_entry_id, p_schedule_type, p_day_of_week, p_specific_date, p_effective_from, p_effective_to, p_start_time, p_end_time,
--         e.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time
--       )
--   ) then
--     return true;
--   end if;
--
--   return false;
-- end;
-- $$;
--
-- alter function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
--   owner to postgres;
-- revoke all on function public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)
--   from public, anon, authenticated;
--
-- create or replace function public.save_timetable_draft_batch(
--   p_section_id uuid,
--   p_changes jsonb
-- )
-- returns jsonb
-- language plpgsql
-- security definer
-- set search_path = pg_catalog, public
-- as $$
-- declare
--   v_institution uuid;
--   v_actor_scope uuid;
--   v_is_admin boolean := false;
--   v_is_coordinator boolean := false;
--   v_change jsonb;
--   v_assignment public.faculty_assignments%rowtype;
--   v_requested_ids uuid[] := '{}';
--   v_locked_id uuid;
--   v_locked_ids uuid[] := '{}';
--   v_ids uuid[] := '{}';
--   v_faculty_ids uuid[] := '{}';
--   v_entry public.timetable_entries%rowtype;
--   v_count integer := 0;
-- begin
--   if auth.uid() is null or not public.current_app_user_is_active() then
--     raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--   end if;
--   v_is_admin := public.is_academic_admin();
--   v_is_coordinator := public.is_faculty_coordinator();
--   if not v_is_admin and not v_is_coordinator then
--     raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--   end if;
--   v_institution := public.current_app_user_institution_id();
--   if v_institution is null then
--     raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--   end if;
--   v_actor_scope := public.current_app_user_default_scope_id();
--   if not public.operational_scope_visible(v_actor_scope) then
--     raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--   end if;
--   if p_section_id is null or pg_catalog.jsonb_typeof(p_changes) <> 'array' then
--     raise exception 'TIMETABLE_VALIDATION';
--   end if;
--   if v_is_admin and not public.academic_enrolment_section_campus_visible(p_section_id) then
--     raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--   end if;
--   for v_change in select value from pg_catalog.jsonb_array_elements(p_changes) loop
--     v_count := v_count + 1;
--     if (v_change->>'endTime')::time <= (v_change->>'startTime')::time
--       or (v_change->>'dayOfWeek')::smallint < 1
--       or (v_change->>'dayOfWeek')::smallint > 7 then
--       raise exception 'TIMETABLE_VALIDATION';
--     end if;
--     v_requested_ids := pg_catalog.array_append(v_requested_ids, (v_change->>'facultyAssignmentId')::uuid);
--   end loop;
--   if v_count < 1 or v_count > 40 then
--     raise exception 'TIMETABLE_VALIDATION';
--   end if;
--   for v_locked_id in
--     select a.id
--     from public.faculty_assignments a
--     where a.institution_id = v_institution
--       and a.id = any(v_requested_ids)
--       and public.operational_scope_visible(a.scope_id)
--       and public.timetable_scopes_compatible(v_institution, v_actor_scope, a.scope_id)
--       and (
--         (v_is_admin and public.academic_enrolment_section_campus_visible(a.section_id))
--         or (not v_is_admin and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id))
--       )
--     order by a.id
--     for share
--   loop
--     v_locked_ids := pg_catalog.array_append(v_locked_ids, v_locked_id);
--   end loop;
--   for v_change in select value from pg_catalog.jsonb_array_elements(p_changes) loop
--     select * into v_assignment
--     from public.faculty_assignments
--     where id = (v_change->>'facultyAssignmentId')::uuid and institution_id = v_institution;
--     if not found or not (v_assignment.id = any(v_locked_ids))
--        or not public.operational_scope_visible(v_assignment.scope_id)
--        or not public.timetable_scopes_compatible(v_institution, v_actor_scope, v_assignment.scope_id) then
--       raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--     end if;
--     if v_is_admin then
--       if not public.academic_enrolment_section_campus_visible(v_assignment.section_id) then
--         raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--       end if;
--     elsif not public.coordinator_has_scope(v_assignment.programme_id, v_assignment.batch_id, v_assignment.semester_id, v_assignment.section_id) then
--       raise exception 'TIMETABLE_FORBIDDEN' using errcode = '42501';
--     end if;
--     if v_assignment.status <> 'ACTIVE' or v_assignment.section_id <> p_section_id or v_assignment.subject_id is null then
--       raise exception 'TIMETABLE_VALIDATION';
--     end if;
--     v_faculty_ids := pg_catalog.array_append(v_faculty_ids, v_assignment.faculty_profile_id);
--     v_ids := pg_catalog.array_append(v_ids, v_assignment.id);
--   end loop;
--   perform public.timetable_acquire_conflict_locks(v_institution, array[p_section_id], v_faculty_ids, null::text[]);
--   if exists (
--     select 1
--     from pg_catalog.jsonb_array_elements(p_changes) with ordinality as left_change(value, ordinal)
--     join pg_catalog.jsonb_array_elements(p_changes) with ordinality as right_change(value, ordinal)
--       on left_change.ordinal < right_change.ordinal
--     where (left_change.value->>'dayOfWeek')::smallint = (right_change.value->>'dayOfWeek')::smallint
--       and public.timetable_times_overlap((left_change.value->>'startTime')::time, (left_change.value->>'endTime')::time, (right_change.value->>'startTime')::time, (right_change.value->>'endTime')::time)
--   ) then
--     raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
--   end if;
--   for v_change in select value from pg_catalog.jsonb_array_elements(p_changes) loop
--     if public.timetable_core_publish_conflict(null, (v_change->>'facultyAssignmentId')::uuid, 'WEEKLY', (v_change->>'dayOfWeek')::smallint, null, (v_change->>'effectiveFrom')::date, null, (v_change->>'startTime')::time, (v_change->>'endTime')::time, null) then
--       raise exception 'TIMETABLE_PUBLISHED_PROTECTED' using errcode = '23P01';
--     end if;
--     if exists (
--       select 1 from public.timetable_entries entry
--       join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
--       join public.faculty_assignments proposed on proposed.id = (v_change->>'facultyAssignmentId')::uuid
--       where entry.institution_id = v_institution and entry.status = 'DRAFT'
--         and public.timetable_scopes_compatible(v_institution, v_actor_scope, entry.scope_id)
--         and (assignment.section_id = p_section_id or assignment.faculty_profile_id = proposed.faculty_profile_id)
--         and public.timetable_entries_schedule_overlaps(null, 'WEEKLY', (v_change->>'dayOfWeek')::smallint, null, (v_change->>'effectiveFrom')::date, null, (v_change->>'startTime')::time, (v_change->>'endTime')::time, entry.id, entry.schedule_type, entry.day_of_week, entry.specific_date, entry.effective_from, entry.effective_to, entry.start_time, entry.end_time)
--     ) or exists (
--       select 1 from public.timetable_exceptions ex
--       join public.timetable_entries entry on entry.id = ex.timetable_entry_id
--       join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
--       join public.faculty_assignments proposed on proposed.id = (v_change->>'facultyAssignmentId')::uuid
--       where entry.institution_id = v_institution and entry.status = 'DRAFT' and ex.type = 'RESCHEDULED'
--         and ex.new_start_time is not null and ex.new_end_time is not null
--         and public.timetable_scopes_compatible(v_institution, v_actor_scope, entry.scope_id)
--         and (assignment.section_id = p_section_id or assignment.faculty_profile_id = proposed.faculty_profile_id)
--         and public.timetable_entries_schedule_overlaps(null, 'WEEKLY', (v_change->>'dayOfWeek')::smallint, null, (v_change->>'effectiveFrom')::date, null, (v_change->>'startTime')::time, (v_change->>'endTime')::time, entry.id, 'ONE_OFF', null, ex.exception_date, ex.exception_date, null, ex.new_start_time, ex.new_end_time)
--     ) then
--       raise exception 'TIMETABLE_SLOT_CONFLICT' using errcode = '23P01';
--     end if;
--   end loop;
--   for v_change in select value from pg_catalog.jsonb_array_elements(p_changes) loop
--     insert into public.timetable_entries (institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, version, scope_id, created_by, updated_by)
--     values (v_institution, (v_change->>'facultyAssignmentId')::uuid, 'WEEKLY', (v_change->>'dayOfWeek')::smallint, (v_change->>'effectiveFrom')::date, (v_change->>'startTime')::time, (v_change->>'endTime')::time, 'DRAFT', 1, v_actor_scope, auth.uid(), auth.uid())
--     returning * into v_entry;
--     perform public.timetable_write_required_audit('TIMETABLE_CREATED', 'TIMETABLE_ENTRY', v_entry.id, null, pg_catalog.jsonb_build_object('status', 'DRAFT', 'faculty_assignment_id', v_entry.faculty_assignment_id), 'Weekly draft batch');
--   end loop;
--   return pg_catalog.jsonb_build_object('saved', v_count);
-- end;
-- $$;
--
-- alter function public.save_timetable_draft_batch(uuid, jsonb) owner to postgres;
-- revoke all on function public.save_timetable_draft_batch(uuid, jsonb) from public, anon;
-- grant execute on function public.save_timetable_draft_batch(uuid, jsonb) to authenticated;
--
-- do $$
-- begin
--   if to_regprocedure('public.save_timetable_draft_batch(uuid, jsonb)') is null
--      or to_regprocedure('public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)') is null then
--     raise exception 'Post-rollback check failed: required function missing';
--   end if;
--   if pg_catalog.has_function_privilege('anon', 'public.save_timetable_draft_batch(uuid, jsonb)', 'EXECUTE')
--      or pg_catalog.has_function_privilege('anon', 'public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)', 'EXECUTE')
--      or pg_catalog.has_function_privilege('authenticated', 'public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)', 'EXECUTE') then
--     raise exception 'Post-rollback check failed: execute privilege leaked';
--   end if;
--   if not pg_catalog.has_function_privilege('authenticated', 'public.save_timetable_draft_batch(uuid, jsonb)', 'EXECUTE') then
--     raise exception 'Post-rollback check failed: authenticated execute grant missing on save_timetable_draft_batch';
--   end if;
-- end $$;
--
-- commit;
