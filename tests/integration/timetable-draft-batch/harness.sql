-- Disposable lab only. Stubs the existing permission helpers so the real
-- save_timetable_draft_batch function can be applied without QA or Production.

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('issm.uid', true), '')::uuid
$$;

create role authenticated nologin;
create role anon nologin;
create role lab_caller nologin;

create table public.sections (
  id uuid primary key,
  campus_id uuid not null
);

create table public.faculty_assignments (
  id uuid primary key,
  institution_id uuid not null,
  faculty_profile_id uuid not null,
  subject_id uuid,
  programme_id uuid not null,
  batch_id uuid not null,
  semester_id uuid not null,
  section_id uuid not null,
  status text not null
);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  faculty_assignment_id uuid not null references public.faculty_assignments (id),
  schedule_type text not null,
  day_of_week smallint,
  specific_date date,
  effective_from date,
  effective_to date,
  start_time time not null,
  end_time time not null,
  room text,
  notes text,
  status text not null,
  version integer not null,
  created_by uuid,
  updated_by uuid,
  constraint timetable_entries_time_check check (end_time > start_time)
);

create table public.lab_students (
  id uuid primary key,
  name text not null
);

create table public.lab_audit (
  id bigint generated always as identity primary key,
  entity_id uuid
);

alter table public.timetable_entries enable row level security;
alter table public.timetable_entries force row level security;

create or replace function public.current_app_user_is_active()
returns boolean language sql stable as $$
  select current_setting('issm.active', true) = 'on'
$$;

create or replace function public.current_app_user_institution_id()
returns uuid language sql stable as $$
  select nullif(current_setting('issm.institution', true), '')::uuid
$$;

create or replace function public.is_academic_admin()
returns boolean language sql stable as $$
  select current_setting('issm.role', true) = 'admin'
$$;

create or replace function public.is_faculty_coordinator()
returns boolean language sql stable as $$
  select current_setting('issm.role', true) = 'coordinator'
$$;

create or replace function public.academic_enrolment_section_campus_visible(p_section_id uuid)
returns boolean language sql stable as $$
  select current_setting('issm.campus', true) = 'all'
    or exists (
      select 1 from public.sections section
      where section.id = p_section_id
        and section.campus_id::text = current_setting('issm.campus', true)
    )
$$;

create or replace function public.coordinator_has_scope(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns boolean language sql stable as $$
  select p_section_id::text = current_setting('issm.scope_section', true)
$$;

create or replace function public.timetable_times_overlap(a_start time, a_end time, b_start time, b_end time)
returns boolean language sql immutable as $$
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
as $$
declare
  v_faculty uuid;
  v_section uuid;
  v_institution uuid;
begin
  v_institution := public.current_app_user_institution_id();
  select assignment.faculty_profile_id, assignment.section_id
    into v_faculty, v_section
  from public.faculty_assignments assignment
  where assignment.id = p_assignment_id
    and assignment.institution_id = v_institution;
  if v_faculty is null then
    raise exception 'TIMETABLE_FORBIDDEN';
  end if;
  return exists (
    select 1
    from public.timetable_entries entry
    join public.faculty_assignments assignment on assignment.id = entry.faculty_assignment_id
    where entry.institution_id = v_institution
      and entry.status = 'PUBLISHED'
      and entry.id is distinct from p_entry_id
      and (assignment.faculty_profile_id = v_faculty or assignment.section_id = v_section)
      and public.timetable_times_overlap(p_start_time, p_end_time, entry.start_time, entry.end_time)
      and p_schedule_type = 'WEEKLY'
      and entry.schedule_type = 'WEEKLY'
      and p_day_of_week is not distinct from entry.day_of_week
      and p_effective_from <= coalesce(entry.effective_to, p_effective_from)
      and entry.effective_from <= coalesce(p_effective_to, entry.effective_from)
  );
end;
$$;

create or replace function public.timetable_write_required_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text
)
returns void
language plpgsql
as $$
begin
  insert into public.lab_audit (entity_id) values (p_entity_id);
end;
$$;

insert into public.sections (id, campus_id) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002');

insert into public.faculty_assignments (
  id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status
) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', 'ACTIVE'),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', 'ACTIVE'),
  ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000002', 'ACTIVE'),
  ('50000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', 'ENDED'),
  ('50000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 'ACTIVE');

insert into public.timetable_entries (
  id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, version, created_by
) values (
  '90000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000002',
  'WEEKLY', 1, '2026-11-01', '09:00', '09:45', 'PUBLISHED', 2,
  '60000000-0000-4000-8000-000000000001'
);

insert into public.timetable_entries (
  id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, version, created_by
) values (
  '90000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000003',
  'WEEKLY', 1, '2026-11-01', '11:00', '11:45', 'DRAFT', 1,
  '60000000-0000-4000-8000-000000000001'
);

insert into public.lab_students (id, name) values
  ('a0000000-0000-4000-8000-000000000001', 'Synthetic Student');

create or replace function public.lab_entry_count()
returns integer
language sql
security definer
set search_path = public
as $$
  select count(*)::integer from public.timetable_entries
$$;

create or replace function public.lab_status(p_id uuid)
returns text
language sql
security definer
set search_path = public
as $$
  select status from public.timetable_entries where id = p_id
$$;

create or replace function public.lab_student_count()
returns integer
language sql
security definer
set search_path = public
as $$
  select count(*)::integer from public.lab_students
$$;

revoke all on function public.lab_entry_count() from public;
revoke all on function public.lab_status(uuid) from public;
revoke all on function public.lab_student_count() from public;
grant execute on function public.lab_entry_count() to lab_caller;
grant execute on function public.lab_status(uuid) to lab_caller;
grant execute on function public.lab_student_count() to lab_caller;

grant usage on schema public to lab_caller;
grant select, insert on public.timetable_entries, public.faculty_assignments, public.sections, public.lab_audit, public.lab_students to lab_caller;
grant execute on all functions in schema public to lab_caller;
