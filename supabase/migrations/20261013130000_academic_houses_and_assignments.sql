-- Phase 2 step 1, migration B: academic houses, student house history,
-- house mentors, and section class teachers.
-- Campus rules match migration A. GSA has no stored campus row. Non-GSA campus
-- comes from current_app_user_campus_id(). GSA must pass p_campus_id, and that
-- campus must be ACTIVE in the caller institution. NULL campus is not access.
-- Houses are seeded only for ACTIVE campuses that already exist on the ACTIVE
-- ISSM institution. Campuses are not invented. Other institutions are not seeded.
-- Names can change later. Codes are immutable. Referenced houses are not deleted.
-- No campus-transfer RPC and no Phase 3 placement snapshot.

-- ---------------------------------------------------------------------------
-- Houses
-- ---------------------------------------------------------------------------
create table public.academic_houses (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  campus_id uuid not null references public.campuses (id) on delete restrict,
  code text not null,
  name text not null,
  status text not null default 'ACTIVE',
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint academic_houses_code_nonblank check (btrim(code) <> '' and code = btrim(code)),
  constraint academic_houses_name_nonblank check (btrim(name) <> ''),
  constraint academic_houses_status_check check (status in ('ACTIVE', 'INACTIVE'))
);

comment on table public.academic_houses is
  'Campus house master. Unique on (campus_id, lower(code)). Deactivate instead of delete.';

create unique index academic_houses_campus_code_lower_uidx
  on public.academic_houses (campus_id, lower(code));

create index academic_houses_campus_status_idx
  on public.academic_houses (campus_id, status);

create trigger academic_houses_set_updated_at
before update on public.academic_houses
for each row execute function public.set_updated_at();

create or replace function public.protect_academic_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'HOUSE_DELETE_FORBIDDEN';
  end if;
  if new.code is distinct from old.code then
    raise exception 'HOUSE_CODE_IMMUTABLE';
  end if;
  if new.campus_id is distinct from old.campus_id
     or new.institution_id is distinct from old.institution_id then
    raise exception 'CAMPUS_IMMUTABLE';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_academic_house() from public, anon, authenticated;

create trigger academic_houses_protect
before update or delete on public.academic_houses
for each row execute function public.protect_academic_house();

insert into public.academic_houses (
  institution_id, campus_id, code, name, status, display_order
)
select campus.institution_id, campus.id, seed.code, seed.name, 'ACTIVE', seed.display_order
from public.campuses campus
join public.institutions institution
  on institution.id = campus.institution_id
cross join (
  values
    ('PEREGRINE'::text, 'Peregrine'::text, 1),
    ('PHOENIX'::text, 'Phoenix'::text, 2),
    ('LOXODONT'::text, 'Loxodont'::text, 3),
    ('RAPTORS'::text, 'Raptors'::text, 4),
    ('PEGASUS'::text, 'Pegasus'::text, 5),
    ('CERBERUS'::text, 'Cerberus'::text, 6),
    ('LEVIATHANS'::text, 'Leviathans'::text, 7),
    ('CRETANBULL'::text, 'Cretanbull'::text, 8),
    ('T_REX'::text, 'T-Rex'::text, 9),
    ('CENTAURS'::text, 'Centaurs'::text, 10)
) as seed(code, name, display_order)
where campus.status = 'ACTIVE'
  and institution.status = 'ACTIVE'
  and institution.short_name = 'ISSM'
  and not exists (
    select 1
    from public.academic_houses house
    where house.campus_id = campus.id
      and lower(house.code) = lower(seed.code)
  );

-- ---------------------------------------------------------------------------
-- Assignment history. One ACTIVE row. Change closes the old row and inserts.
-- Faculty identity is public.users plus faculty_profiles / FACULTY /
-- FACULTY_COORDINATOR. No mentor-person table is created.
-- ---------------------------------------------------------------------------
create table public.student_house_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  house_id uuid not null references public.academic_houses (id) on delete restrict,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  status text not null default 'ACTIVE',
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_house_assignments_status_check check (status in ('ACTIVE', 'CLOSED')),
  constraint student_house_assignments_window_check check (
    effective_to is null or effective_to >= effective_from
  )
);

create unique index student_house_assignments_one_active_uidx
  on public.student_house_assignments (student_profile_id)
  where status = 'ACTIVE';

create index student_house_assignments_student_status_idx
  on public.student_house_assignments (student_profile_id, status);

create trigger student_house_assignments_set_updated_at
before update on public.student_house_assignments
for each row execute function public.set_updated_at();

create table public.academic_house_mentor_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  house_id uuid not null references public.academic_houses (id) on delete restrict,
  faculty_user_id uuid not null references public.users (id) on delete restrict,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  status text not null default 'ACTIVE',
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_house_mentor_assignments_status_check check (status in ('ACTIVE', 'CLOSED')),
  constraint academic_house_mentor_assignments_window_check check (
    effective_to is null or effective_to >= effective_from
  )
);

create unique index academic_house_mentor_assignments_one_active_uidx
  on public.academic_house_mentor_assignments (house_id)
  where status = 'ACTIVE';

create index academic_house_mentor_assignments_house_status_idx
  on public.academic_house_mentor_assignments (house_id, status);

create trigger academic_house_mentor_assignments_set_updated_at
before update on public.academic_house_mentor_assignments
for each row execute function public.set_updated_at();

create table public.section_class_teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  faculty_user_id uuid not null references public.users (id) on delete restrict,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  status text not null default 'ACTIVE',
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint section_class_teacher_assignments_status_check check (status in ('ACTIVE', 'CLOSED')),
  constraint section_class_teacher_assignments_window_check check (
    effective_to is null or effective_to >= effective_from
  )
);

create unique index section_class_teacher_assignments_one_active_uidx
  on public.section_class_teacher_assignments (section_id)
  where status = 'ACTIVE';

create index section_class_teacher_assignments_section_status_idx
  on public.section_class_teacher_assignments (section_id, status);

create trigger section_class_teacher_assignments_set_updated_at
before update on public.section_class_teacher_assignments
for each row execute function public.set_updated_at();

create or replace function public.assert_academics_faculty_on_campus(
  p_faculty_user_id uuid,
  p_campus_id uuid,
  p_institution_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_institution uuid;
  v_has_identity boolean;
  v_has_academics_role boolean;
  v_has_academics_module boolean;
begin
  if p_faculty_user_id is null or p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  select users.institution_id
    into v_user_institution
  from public.users users
  where users.id = p_faculty_user_id
    and users.status = 'ACTIVE';
  if v_user_institution is null or v_user_institution is distinct from p_institution_id then
    raise exception 'FACULTY_NOT_ACADEMICS';
  end if;

  select exists (
    select 1
    from public.faculty_profiles profile
    where profile.user_id = p_faculty_user_id
      and profile.institution_id = p_institution_id
      and profile.status = 'ACTIVE'
  ) or exists (
    select 1
    from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = p_faculty_user_id
      and user_role.status = 'ACTIVE'
      and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
  )
  into v_has_identity;

  select exists (
    select 1
    from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = p_faculty_user_id
      and user_role.status = 'ACTIVE'
      and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
  )
  into v_has_academics_role;

  select exists (
    select 1
    from public.user_module_access access
    where access.user_id = p_faculty_user_id
      and access.institution_id = p_institution_id
      and access.module = 'ACADEMICS'
      and access.status = 'ACTIVE'
  )
  into v_has_academics_module;

  if not v_has_identity or not (v_has_academics_role or v_has_academics_module) then
    raise exception 'FACULTY_NOT_ACADEMICS';
  end if;

  if not exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = p_faculty_user_id
      and access_row.campus_id = p_campus_id
      and access_row.institution_id = p_institution_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
  ) then
    raise exception 'CAMPUS_MISMATCH';
  end if;
end;
$$;

comment on function public.assert_academics_faculty_on_campus(uuid, uuid, uuid) is
  'Faculty user must be an Academics FACULTY or FACULTY_COORDINATOR, or have an ACTIVE faculty_profiles row plus ACADEMICS module access, and an ACTIVE user_campus_access row on the campus. Internal. Not granted.';

revoke all on function public.assert_academics_faculty_on_campus(uuid, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.enforce_student_house_assignment_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_house_campus uuid;
  v_house_institution uuid;
  v_student_campus uuid;
  v_student_institution uuid;
begin
  select house.campus_id, house.institution_id
    into v_house_campus, v_house_institution
  from public.academic_houses house
  where house.id = new.house_id;
  select profile.current_campus_id, profile.institution_id
    into v_student_campus, v_student_institution
  from public.student_profiles profile
  where profile.id = new.student_profile_id;

  if v_house_institution is distinct from new.institution_id
     or v_student_institution is distinct from new.institution_id then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  if v_student_campus is null or v_house_campus is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  if v_house_campus is distinct from v_student_campus then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_student_house_assignment_campus() from public, anon, authenticated;

create trigger student_house_assignments_enforce_campus
before insert or update of house_id, student_profile_id, institution_id
on public.student_house_assignments
for each row execute function public.enforce_student_house_assignment_campus();

create or replace function public.enforce_house_mentor_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_house public.academic_houses%rowtype;
begin
  select * into v_house
  from public.academic_houses house
  where house.id = new.house_id;
  if v_house.institution_id is distinct from new.institution_id then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  perform public.assert_academics_faculty_on_campus(
    new.faculty_user_id,
    v_house.campus_id,
    new.institution_id
  );
  return new;
end;
$$;

revoke all on function public.enforce_house_mentor_campus() from public, anon, authenticated;

create trigger academic_house_mentor_assignments_enforce_campus
before insert or update of house_id, faculty_user_id, institution_id
on public.academic_house_mentor_assignments
for each row execute function public.enforce_house_mentor_campus();

create or replace function public.enforce_section_class_teacher_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_section public.sections%rowtype;
begin
  select * into v_section
  from public.sections section
  where section.id = new.section_id;
  if v_section.institution_id is distinct from new.institution_id then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  if v_section.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  perform public.assert_academics_faculty_on_campus(
    new.faculty_user_id,
    v_section.campus_id,
    new.institution_id
  );
  return new;
end;
$$;

revoke all on function public.enforce_section_class_teacher_campus() from public, anon, authenticated;

create trigger section_class_teacher_assignments_enforce_campus
before insert or update of section_id, faculty_user_id, institution_id
on public.section_class_teacher_assignments
for each row execute function public.enforce_section_class_teacher_campus();

-- Class-teacher rows are dependents. Section campus stays immutable once one exists.
create or replace function public.enforce_section_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_campus uuid;
begin
  select batch.campus_id
    into v_batch_campus
  from public.batches batch
  where batch.id = new.batch_id;

  if tg_op = 'INSERT' and v_batch_campus is not null and new.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if tg_op = 'UPDATE' and new.campus_id is distinct from old.campus_id then
    if exists (
      select 1 from public.student_academic_enrolments enrolment where enrolment.section_id = old.id
      union all
      select 1 from public.faculty_assignments assignment where assignment.section_id = old.id
      union all
      select 1 from public.admission_offering_academic_mappings mapping where mapping.section_id = old.id
      union all
      select 1 from public.admission_student_handovers handover where handover.academic_section_id = old.id
      union all
      select 1 from public.section_class_teacher_assignments teacher where teacher.section_id = old.id
    ) then
      raise exception 'CAMPUS_IMMUTABLE';
    end if;
  end if;

  if new.campus_id is distinct from v_batch_campus then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if new.campus_id is not null and not exists (
    select 1
    from public.campuses campus
    where campus.id = new.campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_section_campus() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RPCs. Writes are RPC-only so every change is audited.
-- ---------------------------------------------------------------------------
create or replace function public.create_academic_house(
  p_campus_id uuid,
  p_code text,
  p_name text,
  p_display_order integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);
  if v_code !~ '^[A-Z0-9_]+$' then
    raise exception 'HOUSE_CODE_INVALID';
  end if;
  if v_name = '' then
    raise exception 'HOUSE_NAME_REQUIRED';
  end if;
  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  insert into public.academic_houses (
    institution_id, campus_id, code, name, status, display_order, created_by, updated_by
  ) values (
    v_inst, p_campus_id, v_code, v_name, 'ACTIVE', coalesce(p_display_order, 0), v_actor, v_actor
  )
  returning id into v_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id, after_json
  ) values (
    v_inst, v_actor, v_role, 'ACADEMIC_HOUSE_CREATED', 'academic_houses', v_id,
    jsonb_build_object('campus_id', p_campus_id, 'code', v_code, 'name', v_name, 'status', 'ACTIVE')
  );
  return v_id;
end;
$$;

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

create or replace function public.assign_student_academic_house(
  p_student_profile_id uuid,
  p_house_id uuid,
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
  v_student public.student_profiles%rowtype;
  v_house public.academic_houses%rowtype;
  v_old_id uuid;
  v_old_house uuid;
  v_new_id uuid;
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_student
  from public.student_profiles profile
  where profile.id = p_student_profile_id
    and profile.institution_id = v_inst
  for update;
  if not found then
    raise exception 'STUDENT_NOT_FOUND';
  end if;
  if v_student.current_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  if v_student.current_campus_id is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_house
  from public.academic_houses house
  where house.id = p_house_id
    and house.institution_id = v_inst;
  if not found then
    raise exception 'HOUSE_NOT_FOUND';
  end if;
  if v_house.status <> 'ACTIVE' then
    raise exception 'HOUSE_INACTIVE';
  end if;
  if v_house.campus_id is distinct from p_campus_id
     or v_house.campus_id is distinct from v_student.current_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select assignment.id, assignment.house_id
    into v_old_id, v_old_house
  from public.student_house_assignments assignment
  where assignment.student_profile_id = p_student_profile_id
    and assignment.status = 'ACTIVE'
  for update;

  if v_old_id is not null and v_old_house = p_house_id then
    return v_old_id;
  end if;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  if v_old_id is not null then
    update public.student_house_assignments
    set status = 'CLOSED',
        effective_to = now(),
        updated_at = now()
    where id = v_old_id;

    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason
    ) values (
      v_inst, v_actor, v_role, 'STUDENT_HOUSE_CLOSED', 'student_house_assignments', v_old_id,
      jsonb_build_object('house_id', v_old_house, 'status', 'ACTIVE'),
      jsonb_build_object('house_id', v_old_house, 'status', 'CLOSED'),
      p_reason
    );
  end if;

  insert into public.student_house_assignments (
    institution_id, student_profile_id, house_id, status, effective_from, assigned_by
  ) values (
    v_inst, p_student_profile_id, p_house_id, 'ACTIVE', now(), v_actor
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'STUDENT_HOUSE_ASSIGNED', 'student_house_assignments', v_new_id,
    case when v_old_id is null then null else jsonb_build_object('house_id', v_old_house, 'status', 'ACTIVE') end,
    jsonb_build_object('house_id', p_house_id, 'student_profile_id', p_student_profile_id, 'status', 'ACTIVE'),
    p_reason
  );
  return v_new_id;
end;
$$;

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

revoke all on function public.create_academic_house(uuid, text, text, integer) from public, anon;
revoke all on function public.update_academic_house(uuid, uuid, text, integer, text, text) from public, anon;
revoke all on function public.assign_student_academic_house(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.assign_section_class_teacher(uuid, uuid, uuid, text) from public, anon;

grant execute on function public.create_academic_house(uuid, text, text, integer) to authenticated;
grant execute on function public.update_academic_house(uuid, uuid, text, integer, text, text) to authenticated;
grant execute on function public.assign_student_academic_house(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.assign_section_class_teacher(uuid, uuid, uuid, text) to authenticated;

comment on function public.create_academic_house(uuid, text, text, integer) is
  'Create a house on p_campus_id. Code is stored uppercase and then immutable. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, HOUSE_CODE_INVALID, HOUSE_NAME_REQUIRED.';
comment on function public.update_academic_house(uuid, uuid, text, integer, text, text) is
  'Edit house name, display_order, and status. Code cannot change. p_campus_id must be the house campus. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, HOUSE_NOT_FOUND, HOUSE_NAME_REQUIRED, HOUSE_STATUS_INVALID, HOUSE_CODE_IMMUTABLE, HOUSE_DELETE_FORBIDDEN.';
comment on function public.assign_student_academic_house(uuid, uuid, uuid, text) is
  'Close the current ACTIVE student house row and insert a new one. House campus must equal student_profiles.current_campus_id and p_campus_id. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, STUDENT_NOT_FOUND, HOUSE_NOT_FOUND, HOUSE_INACTIVE.';
comment on function public.assign_academic_house_mentor(uuid, uuid, uuid, text) is
  'Close the current ACTIVE mentor row and insert a new one. Mentor must be Academics faculty with user_campus_access on the house campus. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, HOUSE_NOT_FOUND, HOUSE_INACTIVE, FACULTY_NOT_ACADEMICS.';
comment on function public.assign_section_class_teacher(uuid, uuid, uuid, text) is
  'Close the current ACTIVE class teacher row and insert a new one. Faculty campus must equal section campus and p_campus_id. Errors: FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, SECTION_NOT_FOUND, FACULTY_NOT_ACADEMICS.';

-- Finalize gains an optional house argument. A supplied house must be on p_campus_id.
-- The house row is inserted in this function, after activation, so both writes
-- share one transaction. assign_student_academic_house closes any other ACTIVE
-- row and inserts the new one. A house failure rolls the handover back.
drop function if exists public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid);

create or replace function public.academics_finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_campus_id uuid,
  p_house_id uuid default null
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_house public.academic_houses%rowtype;
  v_result public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  if p_house_id is not null then
    select * into v_house
    from public.academic_houses house
    where house.id = p_house_id
      and house.institution_id = v_inst;
    if not found then
      raise exception 'HOUSE_NOT_FOUND';
    end if;
    if v_house.campus_id is distinct from p_campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_house.status <> 'ACTIVE' then
      raise exception 'HOUSE_INACTIVE';
    end if;
  end if;

  v_result := public._academics_activate_admission_handover(
    p_confirmation_id,
    p_user_id,
    p_register_number,
    p_campus_id
  );

  if v_result.student_profile_id is not null and exists (
    select 1
    from public.student_house_assignments assignment
    join public.academic_houses house on house.id = assignment.house_id
    where assignment.student_profile_id = v_result.student_profile_id
      and assignment.status = 'ACTIVE'
      and house.campus_id is distinct from p_campus_id
  ) then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if p_house_id is not null then
    if v_result.student_profile_id is null then
      raise exception 'STUDENT_NOT_FOUND';
    end if;
    perform public.assign_student_academic_house(
      v_result.student_profile_id,
      p_house_id,
      p_campus_id,
      'Assigned during admissions handover activation'
    );
  end if;

  return v_result;
end;
$$;

revoke all on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid)
  from public, anon;
grant execute on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid)
  to authenticated;

comment on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid) is
  'Academics activation. Args: confirmation id, user id, register number, campus id, optional house id. p_campus_id must equal the confirmation campus and, for non-GSA, current_app_user_campus_id(). A supplied house is assigned in this transaction via assign_student_academic_house. Errors: ACADEMICS_FORBIDDEN, ACADEMICS_NOT_FOUND, ACADEMICS_VALIDATION, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, HOUSE_NOT_FOUND, HOUSE_INACTIVE, STUDENT_NOT_FOUND, FORBIDDEN.';

-- ---------------------------------------------------------------------------
-- RLS. Houses use campus_id directly. Mentor campus comes from the house.
-- Class-teacher campus comes from the section. Same fail-closed helper as
-- migration A. Authenticated users can read. Mutations stay on the RPCs.
-- ---------------------------------------------------------------------------
alter table public.academic_houses enable row level security;
alter table public.academic_houses force row level security;
alter table public.student_house_assignments enable row level security;
alter table public.student_house_assignments force row level security;
alter table public.academic_house_mentor_assignments enable row level security;
alter table public.academic_house_mentor_assignments force row level security;
alter table public.section_class_teacher_assignments enable row level security;
alter table public.section_class_teacher_assignments force row level security;

revoke all on table public.academic_houses from public, anon, authenticated;
revoke all on table public.student_house_assignments from public, anon, authenticated;
revoke all on table public.academic_house_mentor_assignments from public, anon, authenticated;
revoke all on table public.section_class_teacher_assignments from public, anon, authenticated;

grant select on table public.academic_houses to authenticated;
grant select on table public.student_house_assignments to authenticated;
grant select on table public.academic_house_mentor_assignments to authenticated;
grant select on table public.section_class_teacher_assignments to authenticated;

create policy academic_houses_select
on public.academic_houses
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(campus_id)
  and (
    public.is_academic_admin()
    or public.is_faculty_coordinator()
    or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = auth.uid()
        and user_role.status = 'ACTIVE'
        and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
    )
  )
);

create policy student_house_assignments_select
on public.student_house_assignments
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and (
    student_profile_id = public.current_student_profile_id()
    or (
      exists (
        select 1
        from public.academic_houses house
        where house.id = student_house_assignments.house_id
          and public.operational_row_campus_visible(house.campus_id)
      )
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
        or exists (
          select 1
          from public.user_roles user_role
          join public.roles role on role.id = user_role.role_id
          where user_role.user_id = auth.uid()
            and user_role.status = 'ACTIVE'
            and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
        )
      )
    )
  )
);

create policy academic_house_mentor_assignments_select
on public.academic_house_mentor_assignments
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_houses house
    where house.id = academic_house_mentor_assignments.house_id
      and public.operational_row_campus_visible(house.campus_id)
  )
  and (
    public.is_academic_admin()
    or public.is_faculty_coordinator()
    or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = auth.uid()
        and user_role.status = 'ACTIVE'
        and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
    )
  )
);

create policy section_class_teacher_assignments_select
on public.section_class_teacher_assignments
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and (
    exists (
      select 1
      from public.student_academic_enrolments enrolment
      where enrolment.section_id = section_class_teacher_assignments.section_id
        and enrolment.student_profile_id = public.current_student_profile_id()
        and enrolment.status = 'ACTIVE'
    )
    or (
      exists (
        select 1
        from public.sections section
        where section.id = section_class_teacher_assignments.section_id
          and public.operational_row_campus_visible(section.campus_id)
      )
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
        or exists (
          select 1
          from public.user_roles user_role
          join public.roles role on role.id = user_role.role_id
          where user_role.user_id = auth.uid()
            and user_role.status = 'ACTIVE'
            and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
        )
      )
    )
  )
);
