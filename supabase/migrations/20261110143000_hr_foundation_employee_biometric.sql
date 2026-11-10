-- HR foundation: employee master + biometric device/mapping + immutable raw punches.
-- Institution-scoped. Does NOT activate Production payroll or live eSSL sync.
-- Academic / placement attendance tables are intentionally untouched.
-- Do not apply to Production without separate owner authorization.

begin;

-- ---------------------------------------------------------------------------
-- Masters
-- ---------------------------------------------------------------------------

create table if not exists public.hr_departments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  code text not null,
  name text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_departments_institution_code_uidx unique (institution_id, code)
);

create table if not exists public.hr_designations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  code text not null,
  name text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_designations_institution_code_uidx unique (institution_id, code)
);

create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  employee_code text not null,
  full_name text not null,
  official_email text,
  employment_status text not null default 'ACTIVE'
    check (employment_status in ('ACTIVE', 'INACTIVE', 'PROBATION', 'EXITED')),
  employment_category text not null default 'NON_TEACHING'
    check (employment_category in ('TEACHING', 'NON_TEACHING', 'CONTRACT', 'OTHER')),
  department_id uuid references public.hr_departments (id),
  designation_id uuid references public.hr_designations (id),
  primary_campus_id uuid references public.campuses (id),
  user_id uuid references public.users (id),
  faculty_profile_id uuid references public.faculty_profiles (id),
  joined_on date,
  exited_on date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_employees_institution_code_uidx unique (institution_id, employee_code),
  constraint hr_employees_user_uidx unique (user_id),
  constraint hr_employees_faculty_uidx unique (faculty_profile_id),
  constraint hr_employees_exit_after_join_chk check (
    exited_on is null or joined_on is null or exited_on >= joined_on
  )
);

create index if not exists hr_employees_institution_status_idx
  on public.hr_employees (institution_id, employment_status);

create index if not exists hr_employees_campus_idx
  on public.hr_employees (institution_id, primary_campus_id);

-- ---------------------------------------------------------------------------
-- Biometric registry + mapping
-- ---------------------------------------------------------------------------

create table if not exists public.hr_biometric_devices (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  campus_id uuid references public.campuses (id),
  vendor_name text not null default 'eSSL',
  model_name text not null default 'MB20',
  device_code text not null,
  display_name text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'RETIRED')),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_biometric_devices_institution_code_uidx unique (institution_id, device_code)
);

create table if not exists public.hr_employee_biometric_maps (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  hr_employee_id uuid not null references public.hr_employees (id) on delete cascade,
  vendor_employee_code text not null,
  device_id uuid references public.hr_biometric_devices (id),
  effective_from date not null default (timezone('utc', now()))::date,
  effective_to date,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_employee_biometric_maps_vendor_code_uidx
    unique (institution_id, vendor_employee_code),
  constraint hr_employee_biometric_maps_dates_chk check (
    effective_to is null or effective_to >= effective_from
  )
);

-- ---------------------------------------------------------------------------
-- Import batches + immutable raw events
-- ---------------------------------------------------------------------------

create table if not exists public.hr_attendance_import_batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  source_system text not null default 'ESSL_CSV'
    check (source_system in ('ESSL_CSV', 'ESSL_XLSX', 'ESSL_API', 'SYNTHETIC_TEST')),
  original_filename text,
  status text not null default 'PREVIEWED'
    check (status in ('PREVIEWED', 'COMMITTED', 'FAILED', 'CANCELLED')),
  row_count integer not null default 0,
  accepted_count integer not null default 0,
  duplicate_count integer not null default 0,
  unmatched_count integer not null default 0,
  invalid_count integer not null default 0,
  committed_by uuid references public.users (id),
  committed_at timestamptz,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.hr_attendance_raw_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  import_batch_id uuid references public.hr_attendance_import_batches (id),
  source_system text not null,
  device_code text,
  vendor_employee_code text not null,
  hr_employee_id uuid references public.hr_employees (id),
  punched_at_raw text not null,
  punched_at timestamptz not null,
  punch_direction text
    check (punch_direction is null or punch_direction in ('IN', 'OUT', 'UNKNOWN')),
  source_record_id text,
  content_hash text not null,
  validation_state text not null default 'ACCEPTED'
    check (validation_state in ('ACCEPTED', 'DUPLICATE', 'UNMATCHED', 'INVALID')),
  ingested_at timestamptz not null default timezone('utc', now()),
  constraint hr_attendance_raw_events_content_hash_uidx unique (institution_id, content_hash)
);

create index if not exists hr_attendance_raw_events_employee_time_idx
  on public.hr_attendance_raw_events (institution_id, hr_employee_id, punched_at);

create index if not exists hr_attendance_raw_events_vendor_time_idx
  on public.hr_attendance_raw_events (institution_id, vendor_employee_code, punched_at);

create table if not exists public.hr_audit_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  actor_user_id uuid references public.users (id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- Privileges — ISSM least-privilege pattern (revoke broadly, grant narrowly)
-- Campus-scoped RLS is NOT implemented yet; isolation is institution_id only.
-- GSA access is intentional via is_super_admin() (= is_global_super_admin()) and
-- current_app_user_institution_id(); non-GSA authenticated clients get zero rows.
-- No payroll / salary / bank / tax tables exist in this migration.
-- ---------------------------------------------------------------------------

revoke all on table public.hr_departments from public, anon, authenticated;
revoke all on table public.hr_designations from public, anon, authenticated;
revoke all on table public.hr_employees from public, anon, authenticated;
revoke all on table public.hr_biometric_devices from public, anon, authenticated;
revoke all on table public.hr_employee_biometric_maps from public, anon, authenticated;
revoke all on table public.hr_attendance_import_batches from public, anon, authenticated;
revoke all on table public.hr_attendance_raw_events from public, anon, authenticated;
revoke all on table public.hr_audit_events from public, anon, authenticated;

grant select, insert, update on table public.hr_departments to authenticated;
grant select, insert, update on table public.hr_designations to authenticated;
grant select, insert, update on table public.hr_employees to authenticated;
grant select, insert, update on table public.hr_biometric_devices to authenticated;
grant select, insert, update on table public.hr_employee_biometric_maps to authenticated;
grant select, insert, update on table public.hr_attendance_import_batches to authenticated;
-- Append-only punches: no UPDATE/DELETE table privilege for authenticated clients.
grant select, insert on table public.hr_attendance_raw_events to authenticated;
grant select, insert on table public.hr_audit_events to authenticated;

-- ---------------------------------------------------------------------------
-- RLS — institution isolation; GSA/super-admin write patterns align with people tables
-- ---------------------------------------------------------------------------

alter table public.hr_departments enable row level security;
alter table public.hr_designations enable row level security;
alter table public.hr_employees enable row level security;
alter table public.hr_biometric_devices enable row level security;
alter table public.hr_employee_biometric_maps enable row level security;
alter table public.hr_attendance_import_batches enable row level security;
alter table public.hr_attendance_raw_events enable row level security;
alter table public.hr_audit_events enable row level security;

create policy hr_departments_institution_all
on public.hr_departments for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_designations_institution_all
on public.hr_designations for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_employees_institution_all
on public.hr_employees for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_biometric_devices_institution_all
on public.hr_biometric_devices for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_employee_biometric_maps_institution_all
on public.hr_employee_biometric_maps for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_import_batches_institution_all
on public.hr_attendance_import_batches for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_raw_events_institution_select
on public.hr_attendance_raw_events for select to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_raw_events_institution_insert
on public.hr_attendance_raw_events for insert to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- Raw events are append-only: no update/delete policies for authenticated clients.

create policy hr_audit_events_institution_select
on public.hr_audit_events for select to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_audit_events_institution_insert
on public.hr_audit_events for insert to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- Keep HR module catalogue row present but INACTIVE until institution go-live approval.
update public.modules
set status = 'INACTIVE',
    updated_at = timezone('utc', now())
where code = 'HR';

commit;
