-- ISSM College OS
-- Phase 5: student academic enrolments, faculty assignments, coordinator scope
-- Apply after Phase 2, Phase 3, and Phase 4 migrations.
-- Does NOT create timetable, attendance, assessments, marks, or documents.

-- ---------------------------------------------------------------------------
-- Student academic enrolments (source of truth for placement)
-- ---------------------------------------------------------------------------
create table public.student_academic_enrolments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  specialization_id uuid references public.specializations (id) on delete restrict,
  status text not null default 'ACTIVE',
  effective_from date not null default current_date,
  effective_to date,
  change_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  closed_by uuid references public.users (id) on delete restrict,
  constraint student_academic_enrolments_status_check check (status in ('ACTIVE', 'CLOSED')),
  constraint student_academic_enrolments_dates_check check (
    effective_to is null or effective_to >= effective_from
  ),
  constraint student_academic_enrolments_closed_has_end check (
    status = 'ACTIVE' or effective_to is not null
  )
);

create unique index student_academic_enrolments_one_active_uidx
  on public.student_academic_enrolments (student_profile_id)
  where status = 'ACTIVE';

create index student_academic_enrolments_institution_status_idx
  on public.student_academic_enrolments (institution_id, status);
create index student_academic_enrolments_student_idx
  on public.student_academic_enrolments (student_profile_id, status);
create index student_academic_enrolments_scope_idx
  on public.student_academic_enrolments (programme_id, batch_id, semester_id, section_id);

create trigger student_academic_enrolments_set_updated_at
before update on public.student_academic_enrolments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Faculty assignments (source of truth for teaching authorization)
-- ---------------------------------------------------------------------------
create table public.faculty_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  faculty_profile_id uuid not null references public.faculty_profiles (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  status text not null default 'ACTIVE',
  effective_from date not null default current_date,
  effective_to date,
  change_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  ended_by uuid references public.users (id) on delete restrict,
  constraint faculty_assignments_status_check check (status in ('ACTIVE', 'ENDED')),
  constraint faculty_assignments_dates_check check (
    effective_to is null or effective_to >= effective_from
  ),
  constraint faculty_assignments_ended_has_end check (
    status = 'ACTIVE' or effective_to is not null
  )
);

create unique index faculty_assignments_active_duplicate_uidx
  on public.faculty_assignments (
    faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id
  )
  where status = 'ACTIVE';

create index faculty_assignments_institution_status_idx
  on public.faculty_assignments (institution_id, status);
create index faculty_assignments_faculty_idx
  on public.faculty_assignments (faculty_profile_id, status);
create index faculty_assignments_scope_idx
  on public.faculty_assignments (programme_id, batch_id, semester_id, section_id, subject_id);

create trigger faculty_assignments_set_updated_at
before update on public.faculty_assignments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Pending import mapping consumption (Phase 4 rows stay; new columns only)
-- ---------------------------------------------------------------------------
alter table public.import_job_rows
  add column academic_mapping_status text not null default 'NONE',
  add column academic_mapping_applied_at timestamptz,
  add column academic_mapping_enrolment_id uuid references public.student_academic_enrolments (id) on delete restrict;

alter table public.import_job_rows
  add constraint import_job_rows_academic_mapping_status_check
  check (academic_mapping_status in ('NONE', 'PENDING', 'APPLIED', 'SKIPPED'));

-- ---------------------------------------------------------------------------
-- Hierarchy triggers
-- ---------------------------------------------------------------------------
create or replace function public.assert_enrolment_hierarchy()
returns trigger
language plpgsql
as $$
declare
  student_institution uuid;
  programme_institution uuid;
  batch_row public.batches%rowtype;
  semester_row public.semesters%rowtype;
  section_row public.sections%rowtype;
  specialization_programme uuid;
begin
  select institution_id into student_institution
  from public.student_profiles
  where id = new.student_profile_id;

  if student_institution is null then
    raise exception 'STUDENT_PROFILE_NOT_FOUND';
  end if;
  if student_institution is distinct from new.institution_id then
    raise exception 'ENROLMENT_STUDENT_INSTITUTION_MISMATCH';
  end if;

  select institution_id into programme_institution
  from public.programmes
  where id = new.programme_id;
  if programme_institution is distinct from new.institution_id then
    raise exception 'ENROLMENT_PROGRAMME_INSTITUTION_MISMATCH';
  end if;

  select * into batch_row from public.batches where id = new.batch_id;
  if batch_row.id is null then
    raise exception 'BATCH_NOT_FOUND';
  end if;
  if batch_row.institution_id is distinct from new.institution_id
     or batch_row.programme_id is distinct from new.programme_id then
    raise exception 'ENROLMENT_BATCH_MISMATCH';
  end if;

  select * into semester_row from public.semesters where id = new.semester_id;
  if semester_row.id is null then
    raise exception 'SEMESTER_NOT_FOUND';
  end if;
  if semester_row.institution_id is distinct from new.institution_id
     or semester_row.programme_id is distinct from new.programme_id then
    raise exception 'ENROLMENT_SEMESTER_MISMATCH';
  end if;

  select * into section_row from public.sections where id = new.section_id;
  if section_row.id is null then
    raise exception 'SECTION_NOT_FOUND';
  end if;
  if section_row.institution_id is distinct from new.institution_id
     or section_row.batch_id is distinct from new.batch_id
     or section_row.semester_id is distinct from new.semester_id then
    raise exception 'ENROLMENT_SECTION_MISMATCH';
  end if;

  if new.specialization_id is not null then
    select programme_id into specialization_programme
    from public.specializations
    where id = new.specialization_id;
    if specialization_programme is distinct from new.programme_id then
      raise exception 'ENROLMENT_SPECIALIZATION_MISMATCH';
    end if;
  end if;

  return new;
end;
$$;

create trigger student_academic_enrolments_hierarchy
before insert or update on public.student_academic_enrolments
for each row execute function public.assert_enrolment_hierarchy();

create or replace function public.assert_assignment_hierarchy()
returns trigger
language plpgsql
as $$
declare
  faculty_institution uuid;
  batch_row public.batches%rowtype;
  semester_row public.semesters%rowtype;
  section_row public.sections%rowtype;
  subject_row public.subjects%rowtype;
  programme_institution uuid;
begin
  select institution_id into faculty_institution
  from public.faculty_profiles
  where id = new.faculty_profile_id;
  if faculty_institution is distinct from new.institution_id then
    raise exception 'ASSIGNMENT_FACULTY_INSTITUTION_MISMATCH';
  end if;

  select institution_id into programme_institution
  from public.programmes
  where id = new.programme_id;
  if programme_institution is distinct from new.institution_id then
    raise exception 'ASSIGNMENT_PROGRAMME_INSTITUTION_MISMATCH';
  end if;

  select * into batch_row from public.batches where id = new.batch_id;
  if batch_row.institution_id is distinct from new.institution_id
     or batch_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSIGNMENT_BATCH_MISMATCH';
  end if;

  select * into semester_row from public.semesters where id = new.semester_id;
  if semester_row.institution_id is distinct from new.institution_id
     or semester_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSIGNMENT_SEMESTER_MISMATCH';
  end if;

  select * into section_row from public.sections where id = new.section_id;
  if section_row.institution_id is distinct from new.institution_id
     or section_row.batch_id is distinct from new.batch_id
     or section_row.semester_id is distinct from new.semester_id then
    raise exception 'ASSIGNMENT_SECTION_MISMATCH';
  end if;

  select * into subject_row from public.subjects where id = new.subject_id;
  if subject_row.institution_id is distinct from new.institution_id
     or subject_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSIGNMENT_SUBJECT_MISMATCH';
  end if;
  if subject_row.semester_id is not null
     and subject_row.semester_id is distinct from new.semester_id then
    raise exception 'ASSIGNMENT_SUBJECT_SEMESTER_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger faculty_assignments_hierarchy
before insert or update on public.faculty_assignments
for each row execute function public.assert_assignment_hierarchy();

-- ---------------------------------------------------------------------------
-- Atomic progression (SECURITY INVOKER so RLS still applies)
-- ---------------------------------------------------------------------------
create or replace function public.progress_student_enrolment(
  p_student_profile_id uuid,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_specialization_id uuid,
  p_effective_from date,
  p_change_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  current_row public.student_academic_enrolments%rowtype;
  new_id uuid;
  inst_id uuid;
begin
  select * into current_row
  from public.student_academic_enrolments
  where student_profile_id = p_student_profile_id
    and status = 'ACTIVE'
  for update;

  if current_row.id is null then
    raise exception 'NO_ACTIVE_ENROLMENT';
  end if;

  if current_row.programme_id = p_programme_id
     and current_row.batch_id = p_batch_id
     and current_row.semester_id = p_semester_id
     and current_row.section_id = p_section_id
     and current_row.specialization_id is not distinct from p_specialization_id then
    raise exception 'PROGRESSION_NO_OP';
  end if;

  inst_id := current_row.institution_id;

  update public.student_academic_enrolments
  set
    status = 'CLOSED',
    effective_to = p_effective_from,
    change_reason = coalesce(p_change_reason, change_reason),
    closed_by = auth.uid()
  where id = current_row.id
    and status = 'ACTIVE';

  if not found then
    raise exception 'ENROLMENT_CLOSE_FAILED';
  end if;

  insert into public.student_academic_enrolments (
    institution_id,
    student_profile_id,
    programme_id,
    batch_id,
    semester_id,
    section_id,
    specialization_id,
    status,
    effective_from,
    change_reason,
    created_by
  ) values (
    inst_id,
    p_student_profile_id,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id,
    p_specialization_id,
    'ACTIVE',
    p_effective_from,
    p_change_reason,
    auth.uid()
  )
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.progress_student_enrolment(uuid, uuid, uuid, uuid, uuid, uuid, date, text) from public, anon;
grant execute on function public.progress_student_enrolment(uuid, uuid, uuid, uuid, uuid, uuid, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS helpers (SECURITY DEFINER, pinned search_path, boolean/self id only)
-- ---------------------------------------------------------------------------
create or replace function public.current_student_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.student_profiles
  where user_id = auth.uid()
  limit 1;
$$;

create or replace function public.current_faculty_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.faculty_profiles
  where user_id = auth.uid()
  limit 1;
$$;

-- Hierarchical coordinator scope:
-- NULL dimensions on a scope row mean "all descendants".
-- A non-null dimension must equal the target.
create or replace function public.coordinator_has_scope(
  p_programme_id uuid,
  p_batch_id uuid default null,
  p_semester_id uuid default null,
  p_section_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_role_scopes s
    join public.user_roles ur on ur.id = s.user_role_id
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = auth.uid()
      and ur.status = 'ACTIVE'
      and r.code = 'FACULTY_COORDINATOR'
      and u.status = 'ACTIVE'
      and s.programme_id is not null
      and s.programme_id = p_programme_id
      and (s.batch_id is null or s.batch_id = p_batch_id)
      and (s.semester_id is null or s.semester_id = p_semester_id)
      and (s.section_id is null or s.section_id = p_section_id)
  );
$$;

create or replace function public.faculty_has_assignment(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_assignments a
    where a.faculty_profile_id = public.current_faculty_profile_id()
      and a.status = 'ACTIVE'
      and a.programme_id = p_programme_id
      and a.batch_id = p_batch_id
      and a.semester_id = p_semester_id
      and a.section_id = p_section_id
      and (p_subject_id is null or a.subject_id = p_subject_id)
  );
$$;

create or replace function public.faculty_can_access_student(p_student_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.student_academic_enrolments e
    where e.student_profile_id = p_student_profile_id
      and e.status = 'ACTIVE'
      and public.faculty_has_assignment(
        e.programme_id,
        e.batch_id,
        e.semester_id,
        e.section_id,
        null
      )
  );
$$;

revoke all on function public.current_student_profile_id() from public, anon;
revoke all on function public.current_faculty_profile_id() from public, anon;
revoke all on function public.coordinator_has_scope(uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.faculty_has_assignment(uuid, uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.faculty_can_access_student(uuid) from public, anon;

grant execute on function public.current_student_profile_id() to authenticated;
grant execute on function public.current_faculty_profile_id() to authenticated;
grant execute on function public.coordinator_has_scope(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.faculty_has_assignment(uuid, uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.faculty_can_access_student(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Grants (no DELETE on enrolments/assignments)
-- ---------------------------------------------------------------------------
revoke all on table public.student_academic_enrolments from public, anon, authenticated;
revoke all on table public.faculty_assignments from public, anon, authenticated;

grant select, insert, update on table public.student_academic_enrolments to authenticated;
grant select, insert, update on table public.faculty_assignments to authenticated;

grant insert, update, delete on table public.user_role_scopes to authenticated;

alter table public.student_academic_enrolments enable row level security;
alter table public.faculty_assignments enable row level security;
alter table public.student_academic_enrolments force row level security;
alter table public.faculty_assignments force row level security;

-- Enrolments: student own; faculty via assignment; coordinator via scope; Super Admin manage
create policy student_academic_enrolments_select
on public.student_academic_enrolments
for select
to authenticated
using (
  student_profile_id = public.current_student_profile_id()
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
  or public.faculty_can_access_student(student_profile_id)
);

create policy student_academic_enrolments_insert
on public.student_academic_enrolments
for insert
to authenticated
with check (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

create policy student_academic_enrolments_update
on public.student_academic_enrolments
for update
to authenticated
using (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
)
with check (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

-- Faculty assignments
create policy faculty_assignments_select
on public.faculty_assignments
for select
to authenticated
using (
  faculty_profile_id = public.current_faculty_profile_id()
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

create policy faculty_assignments_insert
on public.faculty_assignments
for insert
to authenticated
with check (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

create policy faculty_assignments_update
on public.faculty_assignments
for update
to authenticated
using (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
)
with check (
  (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

-- Coordinator scoped student identity (not all students)
create policy student_profiles_select_coordinator_scoped
on public.student_profiles
for select
to authenticated
using (
  public.is_faculty_coordinator()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.student_academic_enrolments e
    where e.student_profile_id = student_profiles.id
      and public.coordinator_has_scope(e.programme_id, e.batch_id, e.semester_id, e.section_id)
  )
);

-- Faculty may read student identity only for mapped active enrolments
create policy student_profiles_select_faculty_mapped
on public.student_profiles
for select
to authenticated
using (public.faculty_can_access_student(id));

-- Coordinator may read faculty identities in-institution to assign classes
create policy faculty_profiles_select_coordinator
on public.faculty_profiles
for select
to authenticated
using (
  public.is_faculty_coordinator()
  and institution_id = public.current_app_user_institution_id()
);

-- Super Admin writes coordinator scopes
create policy user_role_scopes_write_super_admin
on public.user_role_scopes
for all
to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

-- Students/faculty may read masters they are linked to (not the full catalogue)
create policy programmes_select_linked
on public.programmes
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.programme_id = programmes.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.programme_id = programmes.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
);

create policy batches_select_linked
on public.batches
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.batch_id = batches.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.batch_id = batches.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
);

create policy semesters_select_linked
on public.semesters
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.semester_id = semesters.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.semester_id = semesters.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
);

create policy sections_select_linked
on public.sections
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.section_id = sections.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.section_id = sections.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
);

create policy subjects_select_linked
on public.subjects
for select
to authenticated
using (
  exists (
    select 1 from public.faculty_assignments a
    where a.subject_id = subjects.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
);

create policy specializations_select_linked
on public.specializations
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.specialization_id = specializations.id
      and e.student_profile_id = public.current_student_profile_id()
  )
);

comment on function public.coordinator_has_scope(uuid, uuid, uuid, uuid) is
  'SECURITY DEFINER. Hierarchical match: null scope dimensions mean descendants. Requires programme_id. EXECUTE granted to authenticated only.';
comment on function public.faculty_has_assignment(uuid, uuid, uuid, uuid, uuid) is
  'SECURITY DEFINER. True when the current faculty has an ACTIVE assignment for the academic dimensions. Optional subject filter.';
comment on function public.faculty_can_access_student(uuid) is
  'SECURITY DEFINER. True when the current faculty has an ACTIVE assignment matching the student ACTIVE enrolment.';
comment on function public.current_student_profile_id() is
  'SECURITY DEFINER. Returns the signed-in user student_profiles.id or null.';
comment on function public.current_faculty_profile_id() is
  'SECURITY DEFINER. Returns the signed-in user faculty_profiles.id or null.';
comment on function public.progress_student_enrolment(uuid, uuid, uuid, uuid, uuid, uuid, date, text) is
  'SECURITY INVOKER. Closes the ACTIVE enrolment and inserts a new ACTIVE row in one transaction.';
comment on column public.import_job_rows.academic_mapping_status is
  'Phase 5 consumption of Phase 4 pendingAcademicMapping. NONE/PENDING/APPLIED/SKIPPED.';
