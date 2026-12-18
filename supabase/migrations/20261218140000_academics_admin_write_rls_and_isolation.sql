-- ISSM College OS — Academics Admin campus-scoped write RLS & isolation hardening
-- Migration: 20261218140000_academics_admin_write_rls_and_isolation.sql
--
-- Root cause addressed:
--   1. Migration 20261013120000_campus_admissions_academic_scope.sql recreated
--      student_profiles_write_super_admin, batches_write_super_admin, and
--      sections_write_super_admin using public.is_super_admin() (GSA-only after
--      20260917180000_phase08f_global_super_admin.sql). Subsequent read fix
--      20261014180000 added SELECT-only policies for is_academic_admin(), leaving
--      non-GSA Academics MODULE_ADMIN unable to update/deactivate students,
--      batches, or sections (returning PGRST116 / 42501 -> generic error).
--   2. update_academic_house allowed deactivating a house while active mentor or
--      student house assignments still referenced it.
--   3. transfer_student_campus and student_campus_transfers lacked TEST/REAL
--      data_class isolation checks.
--   4. unpublish_academic_teaching_material and archive_academic_teaching_material
--      did not verify active user status or campus scope for non-GSA Academics Admins.
--
-- Security guarantees:
--   - RLS remains enabled and forced on all tables.
--   - Global Super Admin policies remain intact.
--   - Academics MODULE_ADMIN writes are strictly bounded to institution_id,
--     operational_row_campus_visible(...) (Alagappa vs Malaysian isolation), and
--     user_id_data_class_visible(...) (TEST vs REAL isolation).
--   - No existing user accounts, roles, or data_class classifications are modified.

-- ---------------------------------------------------------------------------
-- 1. Student profiles: campus- & data-class-scoped write for Academics Admin
-- ---------------------------------------------------------------------------
drop policy if exists student_profiles_write_academic_admin_campus on public.student_profiles;
create policy student_profiles_write_academic_admin_campus
on public.student_profiles
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.user_id_data_class_visible(user_id)
  and public.operational_row_campus_visible(current_campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.user_id_data_class_visible(user_id)
  and public.operational_row_campus_visible(current_campus_id)
);

comment on policy student_profiles_write_academic_admin_campus on public.student_profiles is
  'Academics MODULE_ADMIN write within institution, active campus membership (operational_row_campus_visible), and same TEST/REAL data_class (user_id_data_class_visible). GSA continues to use student_profiles_write_super_admin.';

-- ---------------------------------------------------------------------------
-- 2. Batches & Sections: campus-scoped write for Academics Admin
-- ---------------------------------------------------------------------------
drop policy if exists batches_write_academic_admin_campus on public.batches;
create policy batches_write_academic_admin_campus
on public.batches
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

comment on policy batches_write_academic_admin_campus on public.batches is
  'Academics MODULE_ADMIN write on batches within institution and active campus membership. GSA continues to use batches_write_super_admin.';

drop policy if exists sections_write_academic_admin_campus on public.sections;
create policy sections_write_academic_admin_campus
on public.sections
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

comment on policy sections_write_academic_admin_campus on public.sections is
  'Academics MODULE_ADMIN write on sections within institution and active campus membership. GSA continues to use sections_write_super_admin.';

-- ---------------------------------------------------------------------------
-- 3. Academic Houses: block deactivation when active mentors or students exist
-- ---------------------------------------------------------------------------
create or replace function public.update_academic_house(
  p_house_id uuid,
  p_campus_id uuid,
  p_name text,
  p_display_order integer,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_house public.academic_houses%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_status text := upper(btrim(coalesce(p_status, '')));
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);
  if v_name = '' then
    raise exception 'HOUSE_NAME_REQUIRED';
  end if;
  if v_status not in ('ACTIVE', 'INACTIVE') then
    raise exception 'HOUSE_STATUS_INVALID';
  end if;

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

  if v_status = 'INACTIVE' and v_house.status <> 'INACTIVE' then
    if exists (
      select 1
      from public.student_house_assignments sha
      where sha.house_id = p_house_id
        and sha.institution_id = v_inst
        and sha.status = 'ACTIVE'
    ) then
      raise exception 'HOUSE_HAS_ACTIVE_STUDENTS';
    end if;
    if exists (
      select 1
      from public.academic_house_mentor_assignments hma
      where hma.house_id = p_house_id
        and hma.institution_id = v_inst
        and hma.status = 'ACTIVE'
    ) then
      raise exception 'HOUSE_HAS_ACTIVE_MENTORS';
    end if;
  end if;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  update public.academic_houses
  set name = v_name,
      display_order = coalesce(p_display_order, v_house.display_order),
      status = v_status,
      updated_by = v_actor,
      updated_at = now()
  where id = p_house_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'ACADEMIC_HOUSE_UPDATED', 'academic_houses', p_house_id,
    jsonb_build_object('name', v_house.name, 'display_order', v_house.display_order, 'status', v_house.status, 'code', v_house.code),
    jsonb_build_object('name', v_name, 'display_order', coalesce(p_display_order, v_house.display_order), 'status', v_status, 'code', v_house.code),
    p_reason
  );
end;
$$;

revoke all on function public.update_academic_house(uuid, uuid, text, integer, text, text) from public, anon;
grant execute on function public.update_academic_house(uuid, uuid, text, integer, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Student campus transfers: enforce TEST vs REAL data_class isolation
-- ---------------------------------------------------------------------------
create or replace function public.student_profile_id_data_class_visible(p_student_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when p_student_profile_id is null or auth.uid() is null then false
    else coalesce(
      (
        select public.user_id_data_class_visible(sp.user_id)
        from public.student_profiles sp
        where sp.id = p_student_profile_id
      ),
      false
    )
  end;
$$;

alter function public.student_profile_id_data_class_visible(uuid) owner to postgres;
revoke all on function public.student_profile_id_data_class_visible(uuid) from public, anon;
grant execute on function public.student_profile_id_data_class_visible(uuid) to authenticated;

drop policy if exists student_campus_transfers_restrict_same_data_class on public.student_campus_transfers;
create policy student_campus_transfers_restrict_same_data_class
on public.student_campus_transfers
as restrictive
for select
to authenticated
using (
  public.student_profile_id_data_class_visible(student_profile_id)
);

create or replace function public.transfer_student_campus(
  p_student_profile_id uuid,
  p_to_campus_id uuid,
  p_effective_on date,
  p_reason text,
  p_note text
)
returns public.student_campus_transfers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_student public.student_profiles%rowtype;
  v_from uuid;
  v_to_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_role text;
  v_transfer public.student_campus_transfers%rowtype;
  v_closed_enrolment uuid;
  v_closed_house uuid;
  v_target_code text;
  v_qual_synced boolean := false;
begin
  if p_effective_on is null then
    raise exception 'EFFECTIVE_DATE_REQUIRED';
  end if;
  if p_effective_on < date '2000-01-01' or p_effective_on > (current_date + 366) then
    raise exception 'EFFECTIVE_DATE_INVALID';
  end if;
  if v_reason = '' then
    raise exception 'TRANSFER_REASON_REQUIRED';
  end if;
  if v_actor is null
     or v_inst is null
     or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  if not (public.is_academic_admin() or public.is_admissions_module_admin()) then
    raise exception 'FORBIDDEN';
  end if;
  if p_student_profile_id is null or p_to_campus_id is null then
    raise exception 'STUDENT_NOT_FOUND';
  end if;

  select *
    into v_student
  from public.student_profiles profile
  where profile.id = p_student_profile_id
  for update;
  if not found
     or v_student.institution_id is distinct from v_inst
     or not public.user_id_data_class_visible(v_student.user_id) then
    raise exception 'STUDENT_NOT_FOUND';
  end if;

  v_from := v_student.current_campus_id;
  if v_from is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  perform public.assert_current_app_user_campus_access(v_from);

  select campus.status
    into v_to_status
  from public.campuses campus
  where campus.id = p_to_campus_id
    and campus.institution_id = v_inst;
  if v_to_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_to_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;
  if p_to_campus_id = v_from then
    raise exception 'SAME_CAMPUS';
  end if;

  if exists (
    select 1
    from public.student_campus_transfers open_transfer
    where open_transfer.student_profile_id = v_student.id
      and open_transfer.status = 'READY_FOR_ALLOCATION'
  ) then
    raise exception 'TRANSFER_ALREADY_OPEN';
  end if;

  select enrolment.id
    into v_closed_enrolment
  from public.student_academic_enrolments enrolment
  where enrolment.student_profile_id = v_student.id
    and enrolment.institution_id = v_inst
    and enrolment.status = 'ACTIVE'
  for update;

  if v_closed_enrolment is not null then
    update public.student_academic_enrolments
    set status = 'CLOSED',
        effective_to = greatest(p_effective_on, effective_from),
        change_reason = 'CAMPUS_TRANSFER',
        closed_by = v_actor,
        updated_at = now()
    where id = v_closed_enrolment
      and status = 'ACTIVE';
  end if;

  select assignment.id
    into v_closed_house
  from public.student_house_assignments assignment
  where assignment.student_profile_id = v_student.id
    and assignment.institution_id = v_inst
    and assignment.status = 'ACTIVE'
  for update;

  if v_closed_house is not null then
    update public.student_house_assignments
    set status = 'CLOSED',
        effective_to = greatest(p_effective_on::timestamptz, effective_from),
        updated_at = now()
    where id = v_closed_house
      and status = 'ACTIVE';
  end if;

  v_role := case
    when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN'
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    else 'ADMISSIONS_ADMIN'
  end;

  insert into public.student_campus_transfers (
    institution_id,
    student_profile_id,
    from_campus_id,
    to_campus_id,
    effective_on,
    reason,
    note,
    initiated_by,
    status,
    completed_at
  ) values (
    v_inst,
    v_student.id,
    v_from,
    p_to_campus_id,
    p_effective_on,
    v_reason,
    v_note,
    v_actor,
    'READY_FOR_ALLOCATION',
    null
  )
  returning * into v_transfer;

  perform set_config('issm.campus_transfer', '1', true);

  update public.student_profiles
  set current_campus_id = p_to_campus_id,
      updated_by = v_actor,
      updated_at = now()
  where id = v_student.id
    and institution_id = v_inst
    and current_campus_id = v_from;
  if not found then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select campus.code
    into v_target_code
  from public.campuses campus
  where campus.id = p_to_campus_id
    and campus.institution_id = v_inst;
  update public.placement_student_qualifications
  set campus_id = p_to_campus_id,
      section_name = null,
      house = null,
      mentor_id = null,
      updated_by = v_actor,
      updated_at = now()
  where student_id = v_student.id
    and institution_id = v_inst;
  v_qual_synced := found;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst,
    v_actor,
    v_role,
    'STUDENT_CAMPUS_TRANSFER_STARTED',
    'student_campus_transfers',
    v_transfer.id,
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'user_id', v_student.user_id,
      'current_campus_id', v_from,
      'enrolment_id', v_closed_enrolment,
      'house_assignment_id', v_closed_house
    ),
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'user_id', v_student.user_id,
      'current_campus_id', p_to_campus_id,
      'transfer_id', v_transfer.id,
      'status', 'READY_FOR_ALLOCATION',
      'placement_qualification_synced', v_qual_synced,
      'placement_campus_id', p_to_campus_id,
      'placement_campus_code', v_target_code
    ),
    'CAMPUS_TRANSFER'
  );

  return v_transfer;
exception
  when unique_violation then
    raise exception 'TRANSFER_ALREADY_OPEN';
end;
$$;

revoke all on function public.transfer_student_campus(uuid, uuid, date, text, text) from public, anon;
grant execute on function public.transfer_student_campus(uuid, uuid, date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Teaching materials: enforce active user + campus scope for Academics Admin
-- ---------------------------------------------------------------------------
create or replace function public.unpublish_academic_teaching_material(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty then
    if not public.is_academic_admin() then
      raise exception 'TEACHING_MATERIAL_FORBIDDEN';
    end if;
    if not public.is_global_super_admin() and not (
      exists (
        select 1
        from public.academic_teaching_material_targets t
        where t.material_id = v_row.id
          and public.academic_enrolment_section_campus_visible(t.section_id)
      )
      or exists (
        select 1
        from public.faculty_profiles fp
        join public.user_campus_access uca
          on uca.user_id = fp.user_id
         and uca.institution_id = fp.institution_id
         and uca.status = 'ACTIVE'
         and uca.effective_from <= now()
         and (uca.effective_to is null or uca.effective_to > now())
        where fp.id = v_row.faculty_profile_id
          and public.current_app_user_has_campus_access(uca.campus_id)
      )
    ) then
      raise exception 'TEACHING_MATERIAL_FORBIDDEN';
    end if;
  end if;
  if v_row.status <> 'PUBLISHED' then
    raise exception 'TEACHING_MATERIAL_NOT_PUBLISHED';
  end if;

  update public.academic_teaching_materials
  set status = 'UNPUBLISHED',
      unpublished_at = now(),
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'UNPUBLISHED', v_actor, '{}'::jsonb
  );

  return p_id;
end;
$$;

create or replace function public.archive_academic_teaching_material(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty then
    if not public.is_academic_admin() then
      raise exception 'TEACHING_MATERIAL_FORBIDDEN';
    end if;
    if not public.is_global_super_admin() and not (
      exists (
        select 1
        from public.academic_teaching_material_targets t
        where t.material_id = v_row.id
          and public.academic_enrolment_section_campus_visible(t.section_id)
      )
      or exists (
        select 1
        from public.faculty_profiles fp
        join public.user_campus_access uca
          on uca.user_id = fp.user_id
         and uca.institution_id = fp.institution_id
         and uca.status = 'ACTIVE'
         and uca.effective_from <= now()
         and (uca.effective_to is null or uca.effective_to > now())
        where fp.id = v_row.faculty_profile_id
          and public.current_app_user_has_campus_access(uca.campus_id)
      )
    ) then
      raise exception 'TEACHING_MATERIAL_FORBIDDEN';
    end if;
  end if;
  if v_row.status = 'ARCHIVED' then
    return p_id;
  end if;

  update public.academic_teaching_materials
  set status = 'ARCHIVED',
      archived_at = now(),
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'ARCHIVED', v_actor, jsonb_build_object('fromStatus', v_row.status)
  );

  return p_id;
end;
$$;

revoke all on function public.unpublish_academic_teaching_material(uuid) from public, anon;
grant execute on function public.unpublish_academic_teaching_material(uuid) to authenticated;
revoke all on function public.archive_academic_teaching_material(uuid) from public, anon;
grant execute on function public.archive_academic_teaching_material(uuid) to authenticated;

