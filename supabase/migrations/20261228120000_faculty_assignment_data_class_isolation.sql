-- ISSM College OS — TEST/REAL isolation for faculty assignment writes
-- Migration: 20261228120000_faculty_assignment_data_class_isolation.sql
--
-- TEST/REAL classification lives on public.users.data_class (REAL | TEST | UNKNOWN).
-- identity_data_class_visible() splits sessions into two families: TEST sees only TEST;
-- REAL/UNKNOWN sees only non-TEST. Sections, houses and assignment rows carry no class of
-- their own; their class is the class of the faculty user they point at.
--
-- Gaps closed:
--   1. assign_section_class_teacher / assign_academic_house_mentor checked the incoming
--      faculty's campus but not TEST/REAL, and closed the current ACTIVE holder without
--      checking the holder at all. A TEST session could therefore close a REAL class
--      teacher or mentor (and vice versa) by assigning someone else to the slot.
--   2. faculty_assignments RLS checks institution + section campus only. Nothing in the
--      database checked TEST/REAL for subject teaching create / edit / end / reactivate.
--
-- Changes:
--   * assert_academic_assignment_data_class(incoming, current_holder): internal helper.
--   * assign_section_class_teacher / assign_academic_house_mentor: same signatures; validate
--     incoming faculty and current holder before any close or insert.
--   * faculty_assignments_data_class_guard trigger: every INSERT/UPDATE made by an
--     authenticated session must reference a faculty user visible to that session; on
--     UPDATE the previous faculty must also be visible and in the same TEST/REAL family.
--
-- Unchanged: campus authorization and RLS policies, function grants, historical rows,
-- audit history, faculty_profiles, users and login accounts. No rows are modified.

begin;

do $$
begin
  if to_regprocedure('public.user_id_data_class_visible(uuid)') is null
     or to_regprocedure('public.assert_academics_faculty_on_campus(uuid, uuid, uuid)') is null
     or to_regprocedure('public.assign_section_class_teacher(uuid, uuid, uuid, text)') is null
     or to_regprocedure('public.assign_academic_house_mentor(uuid, uuid, uuid, text)') is null then
    raise exception '20261228120000 requires data-class helpers (20261118120000) and assignment RPCs (20261013130000)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1) Internal helper: incoming faculty + current holder TEST/REAL check
-- ---------------------------------------------------------------------------
create or replace function public.assert_academic_assignment_data_class(
  p_incoming_user_id uuid,
  p_current_holder_user_id uuid default null
)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_incoming_class text;
  v_holder_class text;
begin
  if p_incoming_user_id is null
     or not public.user_id_data_class_visible(p_incoming_user_id) then
    raise exception 'DATA_CLASS_FORBIDDEN';
  end if;

  if p_current_holder_user_id is null or p_current_holder_user_id = p_incoming_user_id then
    return;
  end if;

  if not public.user_id_data_class_visible(p_current_holder_user_id) then
    raise exception 'DATA_CLASS_FORBIDDEN';
  end if;

  select coalesce(u.data_class, 'UNKNOWN') into v_incoming_class
  from public.users u
  where u.id = p_incoming_user_id;
  select coalesce(u.data_class, 'UNKNOWN') into v_holder_class
  from public.users u
  where u.id = p_current_holder_user_id;

  -- Explicit family comparison so the rule holds even if session visibility is widened later.
  if (coalesce(v_incoming_class, 'UNKNOWN') = 'TEST')
     is distinct from (coalesce(v_holder_class, 'UNKNOWN') = 'TEST') then
    raise exception 'DATA_CLASS_MISMATCH';
  end if;
end;
$$;

comment on function public.assert_academic_assignment_data_class(uuid, uuid) is
  'Internal. Raises DATA_CLASS_FORBIDDEN unless the incoming faculty user (and the current holder, when given) is visible to the session under user_id_data_class_visible, and DATA_CLASS_MISMATCH when incoming and holder are in different TEST/REAL families. Not granted.';

revoke all on function public.assert_academic_assignment_data_class(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) assign_academic_house_mentor: validate incoming mentor + current mentor first
-- ---------------------------------------------------------------------------
create or replace function public.assign_academic_house_mentor(
  p_house_id uuid,
  p_faculty_user_id uuid,
  p_campus_id uuid,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_house public.academic_houses%rowtype;
  v_old_id uuid;
  v_old_faculty uuid;
  v_new_id uuid;
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_house
  from public.academic_houses house
  where house.id = p_house_id
    and house.institution_id = v_inst
  for update;
  if not found then
    raise exception 'HOUSE_NOT_FOUND';
  end if;
  if v_house.campus_id is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if v_house.status <> 'ACTIVE' then
    raise exception 'HOUSE_INACTIVE';
  end if;

  perform public.assert_academics_faculty_on_campus(p_faculty_user_id, p_campus_id, v_inst);

  select assignment.id, assignment.faculty_user_id
    into v_old_id, v_old_faculty
  from public.academic_house_mentor_assignments assignment
  where assignment.house_id = p_house_id
    and assignment.status = 'ACTIVE'
  for update;

  -- All checks complete before any row is closed or inserted.
  perform public.assert_academic_assignment_data_class(p_faculty_user_id, v_old_faculty);

  if v_old_id is not null and v_old_faculty = p_faculty_user_id then
    return v_old_id;
  end if;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  if v_old_id is not null then
    update public.academic_house_mentor_assignments
    set status = 'CLOSED',
        effective_to = now(),
        updated_at = now()
    where id = v_old_id;

    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason
    ) values (
      v_inst, v_actor, v_role, 'ACADEMIC_HOUSE_MENTOR_CLOSED', 'academic_house_mentor_assignments', v_old_id,
      jsonb_build_object('faculty_user_id', v_old_faculty, 'status', 'ACTIVE'),
      jsonb_build_object('faculty_user_id', v_old_faculty, 'status', 'CLOSED'),
      p_reason
    );
  end if;

  insert into public.academic_house_mentor_assignments (
    institution_id, house_id, faculty_user_id, status, effective_from, assigned_by
  ) values (
    v_inst, p_house_id, p_faculty_user_id, 'ACTIVE', now(), v_actor
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'ACADEMIC_HOUSE_MENTOR_ASSIGNED', 'academic_house_mentor_assignments', v_new_id,
    case when v_old_id is null then null else jsonb_build_object('faculty_user_id', v_old_faculty) end,
    jsonb_build_object('house_id', p_house_id, 'faculty_user_id', p_faculty_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    p_reason
  );
  return v_new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) assign_section_class_teacher: validate incoming teacher + current teacher first
-- ---------------------------------------------------------------------------
create or replace function public.assign_section_class_teacher(
  p_section_id uuid,
  p_faculty_user_id uuid,
  p_campus_id uuid,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_section public.sections%rowtype;
  v_old_id uuid;
  v_old_faculty uuid;
  v_new_id uuid;
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_section
  from public.sections section
  where section.id = p_section_id
    and section.institution_id = v_inst
  for update;
  if not found then
    raise exception 'SECTION_NOT_FOUND';
  end if;
  if v_section.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  if v_section.campus_id is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  perform public.assert_academics_faculty_on_campus(p_faculty_user_id, v_section.campus_id, v_inst);

  select assignment.id, assignment.faculty_user_id
    into v_old_id, v_old_faculty
  from public.section_class_teacher_assignments assignment
  where assignment.section_id = p_section_id
    and assignment.status = 'ACTIVE'
  for update;

  -- All checks complete before any row is closed or inserted.
  perform public.assert_academic_assignment_data_class(p_faculty_user_id, v_old_faculty);

  if v_old_id is not null and v_old_faculty = p_faculty_user_id then
    return v_old_id;
  end if;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  if v_old_id is not null then
    update public.section_class_teacher_assignments
    set status = 'CLOSED',
        effective_to = now(),
        updated_at = now()
    where id = v_old_id;

    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason
    ) values (
      v_inst, v_actor, v_role, 'SECTION_CLASS_TEACHER_CLOSED', 'section_class_teacher_assignments', v_old_id,
      jsonb_build_object('faculty_user_id', v_old_faculty, 'status', 'ACTIVE'),
      jsonb_build_object('faculty_user_id', v_old_faculty, 'status', 'CLOSED'),
      p_reason
    );
  end if;

  insert into public.section_class_teacher_assignments (
    institution_id, section_id, faculty_user_id, status, effective_from, assigned_by
  ) values (
    v_inst, p_section_id, p_faculty_user_id, 'ACTIVE', now(), v_actor
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'SECTION_CLASS_TEACHER_ASSIGNED', 'section_class_teacher_assignments', v_new_id,
    case when v_old_id is null then null else jsonb_build_object('faculty_user_id', v_old_faculty) end,
    jsonb_build_object('section_id', p_section_id, 'faculty_user_id', p_faculty_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    p_reason
  );
  return v_new_id;
end;
$$;

revoke all on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.assign_section_class_teacher(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.assign_section_class_teacher(uuid, uuid, uuid, text) to authenticated;

comment on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) is
  'Close the current ACTIVE mentor row and insert a new one. Mentor must be Academics faculty with user_campus_access on the house campus. Incoming and current mentor must both be visible to the session and in the same TEST/REAL family; all checks run before any write. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, HOUSE_NOT_FOUND, HOUSE_INACTIVE, FACULTY_NOT_ACADEMICS, DATA_CLASS_FORBIDDEN, DATA_CLASS_MISMATCH.';
comment on function public.assign_section_class_teacher(uuid, uuid, uuid, text) is
  'Close the current ACTIVE class teacher row and insert a new one. Faculty campus must equal section campus and p_campus_id. Incoming and current class teacher must both be visible to the session and in the same TEST/REAL family; all checks run before any write. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, SECTION_NOT_FOUND, FACULTY_NOT_ACADEMICS, DATA_CLASS_FORBIDDEN, DATA_CLASS_MISMATCH.';

-- ---------------------------------------------------------------------------
-- 4) Subject teaching assignments: TEST/REAL guard on every authenticated write
-- ---------------------------------------------------------------------------
-- A trigger (not only RLS) so security definer RPCs that write faculty_assignments
-- under a user session are covered too. Sessions without auth.uid() (service role,
-- migrations, maintenance) are trusted backend paths and are not classified.
create or replace function public.enforce_faculty_assignment_data_class()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_new_user uuid;
  v_old_user uuid;
begin
  if auth.uid() is null then
    return new;
  end if;

  select fp.user_id into v_new_user
  from public.faculty_profiles fp
  where fp.id = new.faculty_profile_id;

  if tg_op = 'UPDATE' then
    select fp.user_id into v_old_user
    from public.faculty_profiles fp
    where fp.id = old.faculty_profile_id;
  end if;

  perform public.assert_academic_assignment_data_class(v_new_user, v_old_user);
  return new;
end;
$$;

comment on function public.enforce_faculty_assignment_data_class() is
  'Trigger. For authenticated sessions, the faculty on a new or updated faculty_assignments row (and the previous faculty on UPDATE) must be visible under TEST/REAL isolation. Raises DATA_CLASS_FORBIDDEN / DATA_CLASS_MISMATCH.';

revoke all on function public.enforce_faculty_assignment_data_class()
  from public, anon, authenticated;

drop trigger if exists faculty_assignments_data_class_guard on public.faculty_assignments;
create trigger faculty_assignments_data_class_guard
before insert or update on public.faculty_assignments
for each row execute function public.enforce_faculty_assignment_data_class();

commit;
