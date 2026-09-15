-- ISSM College OS
-- Phase 3: Academic Masters (ACAD-01)
-- Does not invent ISSM programme/batch/semester names.
-- Apply after 20260912100000_phase02_foundation.sql

-- ---------------------------------------------------------------------------
-- Programmes
-- ---------------------------------------------------------------------------
create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint programmes_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint programmes_code_not_blank check (length(btrim(code)) > 0),
  constraint programmes_name_not_blank check (length(btrim(name)) > 0)
);

create unique index programmes_institution_code_uidx
  on public.programmes (institution_id, lower(btrim(code)));
create unique index programmes_institution_name_uidx
  on public.programmes (institution_id, lower(btrim(name)));
create index programmes_institution_status_idx
  on public.programmes (institution_id, status);

create trigger programmes_set_updated_at
before update on public.programmes
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Academic years
-- ---------------------------------------------------------------------------
create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  starts_on date not null,
  ends_on date not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint academic_years_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint academic_years_code_not_blank check (length(btrim(code)) > 0),
  constraint academic_years_name_not_blank check (length(btrim(name)) > 0),
  constraint academic_years_dates_check check (ends_on > starts_on)
);

create unique index academic_years_institution_code_uidx
  on public.academic_years (institution_id, lower(btrim(code)));
create index academic_years_institution_status_idx
  on public.academic_years (institution_id, status);

create trigger academic_years_set_updated_at
before update on public.academic_years
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Batches (belong to a programme; academic year is optional/separate)
-- ---------------------------------------------------------------------------
create table public.batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  academic_year_id uuid references public.academic_years (id) on delete restrict,
  name text not null,
  code text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint batches_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint batches_name_not_blank check (length(btrim(name)) > 0)
);

create unique index batches_programme_name_uidx
  on public.batches (programme_id, lower(btrim(name)));
create index batches_institution_status_idx
  on public.batches (institution_id, status);
create index batches_programme_id_idx
  on public.batches (programme_id);

create trigger batches_set_updated_at
before update on public.batches
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Semesters
-- ---------------------------------------------------------------------------
create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  name text not null,
  sequence_no integer not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint semesters_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint semesters_name_not_blank check (length(btrim(name)) > 0),
  constraint semesters_sequence_positive check (sequence_no > 0)
);

create unique index semesters_programme_sequence_uidx
  on public.semesters (programme_id, sequence_no);
create unique index semesters_programme_name_uidx
  on public.semesters (programme_id, lower(btrim(name)));
create index semesters_institution_status_idx
  on public.semesters (institution_id, status);

create trigger semesters_set_updated_at
before update on public.semesters
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Sections (batch + semester)
-- ---------------------------------------------------------------------------
create table public.sections (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  name text not null,
  code text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint sections_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint sections_name_not_blank check (length(btrim(name)) > 0)
);

create unique index sections_batch_semester_name_uidx
  on public.sections (batch_id, semester_id, lower(btrim(name)));
create index sections_institution_status_idx
  on public.sections (institution_id, status);

create trigger sections_set_updated_at
before update on public.sections
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Subjects
-- ---------------------------------------------------------------------------
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  semester_id uuid references public.semesters (id) on delete restrict,
  code text not null,
  name text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint subjects_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint subjects_code_not_blank check (length(btrim(code)) > 0),
  constraint subjects_name_not_blank check (length(btrim(name)) > 0)
);

create unique index subjects_programme_code_uidx
  on public.subjects (programme_id, lower(btrim(code)));
create index subjects_institution_status_idx
  on public.subjects (institution_id, status);

create trigger subjects_set_updated_at
before update on public.subjects
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Specializations — optional until DEC-01. Never required by other tables.
-- ---------------------------------------------------------------------------
create table public.specializations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  code text,
  name text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint specializations_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint specializations_name_not_blank check (length(btrim(name)) > 0)
);

create unique index specializations_programme_name_uidx
  on public.specializations (programme_id, lower(btrim(name)));
create index specializations_institution_status_idx
  on public.specializations (institution_id, status);

create trigger specializations_set_updated_at
before update on public.specializations
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Hierarchy guards
-- ---------------------------------------------------------------------------
create or replace function public.assert_same_institution_programme()
returns trigger
language plpgsql
as $$
declare
  programme_institution uuid;
begin
  select institution_id into programme_institution
  from public.programmes
  where id = new.programme_id;

  if programme_institution is null then
    raise exception 'PROGRAMME_NOT_FOUND';
  end if;

  if programme_institution is distinct from new.institution_id then
    raise exception 'INSTITUTION_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger batches_same_institution
before insert or update on public.batches
for each row execute function public.assert_same_institution_programme();

create trigger semesters_same_institution
before insert or update on public.semesters
for each row execute function public.assert_same_institution_programme();

create trigger subjects_same_institution
before insert or update on public.subjects
for each row execute function public.assert_same_institution_programme();

create trigger specializations_same_institution
before insert or update on public.specializations
for each row execute function public.assert_same_institution_programme();

create or replace function public.assert_batch_academic_year_institution()
returns trigger
language plpgsql
as $$
declare
  year_institution uuid;
begin
  if new.academic_year_id is null then
    return new;
  end if;

  select institution_id into year_institution
  from public.academic_years
  where id = new.academic_year_id;

  if year_institution is null then
    raise exception 'ACADEMIC_YEAR_NOT_FOUND';
  end if;

  if year_institution is distinct from new.institution_id then
    raise exception 'INSTITUTION_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger batches_academic_year_institution
before insert or update on public.batches
for each row execute function public.assert_batch_academic_year_institution();

create or replace function public.assert_section_hierarchy()
returns trigger
language plpgsql
as $$
declare
  batch_programme uuid;
  batch_institution uuid;
  semester_programme uuid;
  semester_institution uuid;
begin
  select programme_id, institution_id
    into batch_programme, batch_institution
  from public.batches
  where id = new.batch_id;

  select programme_id, institution_id
    into semester_programme, semester_institution
  from public.semesters
  where id = new.semester_id;

  if batch_programme is null or semester_programme is null then
    raise exception 'SECTION_PARENT_NOT_FOUND';
  end if;

  if batch_programme is distinct from semester_programme then
    raise exception 'SECTION_HIERARCHY_MISMATCH';
  end if;

  if new.institution_id is distinct from batch_institution
     or new.institution_id is distinct from semester_institution then
    raise exception 'INSTITUTION_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger sections_hierarchy
before insert or update on public.sections
for each row execute function public.assert_section_hierarchy();

create or replace function public.assert_subject_semester_hierarchy()
returns trigger
language plpgsql
as $$
declare
  semester_programme uuid;
begin
  if new.semester_id is null then
    return new;
  end if;

  select programme_id into semester_programme
  from public.semesters
  where id = new.semester_id;

  if semester_programme is null then
    raise exception 'SEMESTER_NOT_FOUND';
  end if;

  if semester_programme is distinct from new.programme_id then
    raise exception 'SUBJECT_SEMESTER_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger subjects_semester_hierarchy
before insert or update on public.subjects
for each row execute function public.assert_subject_semester_hierarchy();

-- ---------------------------------------------------------------------------
-- Connect Phase 2 scope placeholders to real masters
-- ---------------------------------------------------------------------------
alter table public.user_role_scopes
  add constraint user_role_scopes_programme_id_fkey
    foreign key (programme_id) references public.programmes (id) on delete restrict,
  add constraint user_role_scopes_batch_id_fkey
    foreign key (batch_id) references public.batches (id) on delete restrict,
  add constraint user_role_scopes_semester_id_fkey
    foreign key (semester_id) references public.semesters (id) on delete restrict,
  add constraint user_role_scopes_section_id_fkey
    foreign key (section_id) references public.sections (id) on delete restrict;

comment on column public.user_role_scopes.department_key is
  'Unresolved DEC-01 department scope. No department master exists yet.';

-- ---------------------------------------------------------------------------
-- RLS helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_faculty_coordinator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = auth.uid()
      and ur.status = 'ACTIVE'
      and r.code = 'FACULTY_COORDINATOR'
      and u.status = 'ACTIVE'
  );
$$;

-- ---------------------------------------------------------------------------
-- Grants and RLS — no public/anon access, no DELETE
-- ---------------------------------------------------------------------------
revoke all on table public.programmes from public, anon, authenticated;
revoke all on table public.academic_years from public, anon, authenticated;
revoke all on table public.batches from public, anon, authenticated;
revoke all on table public.semesters from public, anon, authenticated;
revoke all on table public.sections from public, anon, authenticated;
revoke all on table public.subjects from public, anon, authenticated;
revoke all on table public.specializations from public, anon, authenticated;

grant select on table public.programmes to authenticated;
grant select on table public.academic_years to authenticated;
grant select on table public.batches to authenticated;
grant select on table public.semesters to authenticated;
grant select on table public.sections to authenticated;
grant select on table public.subjects to authenticated;
grant select on table public.specializations to authenticated;

grant insert, update on table public.programmes to authenticated;
grant insert, update on table public.academic_years to authenticated;
grant insert, update on table public.batches to authenticated;
grant insert, update on table public.semesters to authenticated;
grant insert, update on table public.sections to authenticated;
grant insert, update on table public.subjects to authenticated;
grant insert, update on table public.specializations to authenticated;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'programmes',
    'academic_years',
    'batches',
    'semesters',
    'sections',
    'subjects',
    'specializations'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('alter table public.%I force row level security', tbl);
  end loop;
end;
$$;

-- Super Admin + Coordinator may read institution masters.
-- Faculty and students have no direct master-table access.
create policy programmes_select_admin_or_coordinator
on public.programmes for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy academic_years_select_admin_or_coordinator
on public.academic_years for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy batches_select_admin_or_coordinator
on public.batches for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy semesters_select_admin_or_coordinator
on public.semesters for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy sections_select_admin_or_coordinator
on public.sections for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy subjects_select_admin_or_coordinator
on public.subjects for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

create policy specializations_select_admin_or_coordinator
on public.specializations for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
);

-- Writes: Super Admin only. Coordinator write is not approved.
create policy programmes_write_super_admin
on public.programmes for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy academic_years_write_super_admin
on public.academic_years for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy batches_write_super_admin
on public.batches for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy semesters_write_super_admin
on public.semesters for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy sections_write_super_admin
on public.sections for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy subjects_write_super_admin
on public.subjects for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy specializations_write_super_admin
on public.specializations for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);
