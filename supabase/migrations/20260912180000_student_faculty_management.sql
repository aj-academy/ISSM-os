-- ISSM College OS
-- Phase 4: student/faculty identity and imports
-- Apply after Phase 2 and Phase 3 migrations.
-- Does NOT create student_academic_enrolments or faculty_assignments.

-- ---------------------------------------------------------------------------
-- Student profiles (identity only — no academic placement columns)
-- ---------------------------------------------------------------------------
create table public.student_profiles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null unique references public.users (id) on delete restrict,
  register_number text not null,
  full_name text not null,
  official_email text not null,
  mobile text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint student_profiles_status_check check (
    status in ('ACTIVE', 'INACTIVE', 'COMPLETED', 'DISCONTINUED')
  ),
  constraint student_profiles_register_not_blank check (length(btrim(register_number)) > 0),
  constraint student_profiles_name_not_blank check (length(btrim(full_name)) > 0),
  constraint student_profiles_email_not_blank check (length(btrim(official_email)) > 0)
);

create unique index student_profiles_institution_register_uidx
  on public.student_profiles (institution_id, lower(btrim(register_number)));
create unique index student_profiles_institution_email_uidx
  on public.student_profiles (institution_id, lower(btrim(official_email)));
create index student_profiles_institution_status_idx
  on public.student_profiles (institution_id, status);
create index student_profiles_user_id_idx
  on public.student_profiles (user_id);

create trigger student_profiles_set_updated_at
before update on public.student_profiles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Faculty profiles
-- ---------------------------------------------------------------------------
create table public.faculty_profiles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null unique references public.users (id) on delete restrict,
  employee_id text not null,
  full_name text not null,
  official_email text not null,
  phone text,
  department text,
  designation text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint faculty_profiles_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint faculty_profiles_employee_not_blank check (length(btrim(employee_id)) > 0),
  constraint faculty_profiles_name_not_blank check (length(btrim(full_name)) > 0),
  constraint faculty_profiles_email_not_blank check (length(btrim(official_email)) > 0)
);

create unique index faculty_profiles_institution_employee_uidx
  on public.faculty_profiles (institution_id, lower(btrim(employee_id)));
create unique index faculty_profiles_institution_email_uidx
  on public.faculty_profiles (institution_id, lower(btrim(official_email)));
create index faculty_profiles_institution_status_idx
  on public.faculty_profiles (institution_id, status);
create index faculty_profiles_user_id_idx
  on public.faculty_profiles (user_id);

create trigger faculty_profiles_set_updated_at
before update on public.faculty_profiles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Import jobs
-- ---------------------------------------------------------------------------
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  type text not null,
  status text not null default 'UPLOADED',
  source_filename text not null,
  source_storage_path text,
  total_rows integer not null default 0,
  valid_rows integer not null default 0,
  invalid_rows integer not null default 0,
  imported_rows integer not null default 0,
  failed_rows integer not null default 0,
  skipped_rows integer not null default 0,
  created_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint import_jobs_type_check check (type in ('STUDENT', 'FACULTY')),
  constraint import_jobs_status_check check (
    status in ('UPLOADED', 'VALIDATING', 'PREVIEWED', 'IMPORTING', 'COMPLETED', 'FAILED')
  )
);

create index import_jobs_institution_created_idx
  on public.import_jobs (institution_id, created_at desc);

create trigger import_jobs_set_updated_at
before update on public.import_jobs
for each row execute function public.set_updated_at();

create table public.import_job_rows (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.import_jobs (id) on delete restrict,
  row_number integer not null,
  raw_payload jsonb not null default '{}'::jsonb,
  normalized_payload jsonb not null default '{}'::jsonb,
  status text not null,
  errors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint import_job_rows_status_check check (
    status in ('VALID', 'INVALID', 'IMPORTED', 'SKIPPED_DUPLICATE', 'FAILED')
  ),
  constraint import_job_rows_job_row_key unique (job_id, row_number)
);

create index import_job_rows_job_status_idx
  on public.import_job_rows (job_id, status);

-- ---------------------------------------------------------------------------
-- Super Admin may update application users in their institution
-- (status sync on deactivate). Column restriction is enforced in services.
-- ---------------------------------------------------------------------------
grant update on table public.users to authenticated;

create policy users_update_super_admin
on public.users
for update
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- ---------------------------------------------------------------------------
-- Grants and RLS
-- ---------------------------------------------------------------------------
revoke all on table public.student_profiles from public, anon, authenticated;
revoke all on table public.faculty_profiles from public, anon, authenticated;
revoke all on table public.import_jobs from public, anon, authenticated;
revoke all on table public.import_job_rows from public, anon, authenticated;

grant select, insert, update on table public.student_profiles to authenticated;
grant select, insert, update on table public.faculty_profiles to authenticated;
grant select, insert, update on table public.import_jobs to authenticated;
grant select, insert, update on table public.import_job_rows to authenticated;

alter table public.student_profiles enable row level security;
alter table public.faculty_profiles enable row level security;
alter table public.import_jobs enable row level security;
alter table public.import_job_rows enable row level security;

alter table public.student_profiles force row level security;
alter table public.faculty_profiles force row level security;
alter table public.import_jobs force row level security;
alter table public.import_job_rows force row level security;

-- Students: own profile only. Super Admin: institution manage.
-- Faculty and Coordinator have NO student-profile list in Phase 4.
create policy student_profiles_select_own_or_super_admin
on public.student_profiles
for select
to authenticated
using (
  user_id = auth.uid()
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

create policy student_profiles_write_super_admin
on public.student_profiles
for all
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- Faculty: own profile only. Super Admin: institution manage.
create policy faculty_profiles_select_own_or_super_admin
on public.faculty_profiles
for select
to authenticated
using (
  user_id = auth.uid()
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

create policy faculty_profiles_write_super_admin
on public.faculty_profiles
for all
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- Imports: Super Admin only
create policy import_jobs_super_admin
on public.import_jobs
for all
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy import_job_rows_super_admin
on public.import_job_rows
for all
to authenticated
using (
  public.is_super_admin()
  and exists (
    select 1
    from public.import_jobs j
    where j.id = import_job_rows.job_id
      and j.institution_id = public.current_app_user_institution_id()
  )
)
with check (
  public.is_super_admin()
  and exists (
    select 1
    from public.import_jobs j
    where j.id = import_job_rows.job_id
      and j.institution_id = public.current_app_user_institution_id()
  )
);
