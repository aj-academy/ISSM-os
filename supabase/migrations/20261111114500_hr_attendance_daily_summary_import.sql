-- HR attendance: vendor daily-summary CSV ingestion (eSSL muster / Punch Records).
-- Separate from immutable raw punch events. Does NOT activate payroll or live eSSL API.
-- Do not apply to shared QA or Production without separate owner authorization.
-- Prepared for disposable local database verification first.

begin;

-- ---------------------------------------------------------------------------
-- Import batch metadata for dual-format CSV (raw punch vs daily summary)
-- ---------------------------------------------------------------------------

alter table public.hr_attendance_import_batches
  add column if not exists import_format text not null default 'RAW_PUNCH';

alter table public.hr_attendance_import_batches
  drop constraint if exists hr_attendance_import_batches_import_format_chk;

alter table public.hr_attendance_import_batches
  add constraint hr_attendance_import_batches_import_format_chk
  check (import_format in ('RAW_PUNCH', 'DAILY_SUMMARY'));

alter table public.hr_attendance_import_batches
  add column if not exists reporting_period_start date;

alter table public.hr_attendance_import_batches
  add column if not exists reporting_period_end date;

alter table public.hr_attendance_import_batches
  add column if not exists preview_metrics jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- Reviewable vendor company → campus mapping (explicit; never silent)
-- ---------------------------------------------------------------------------

create table if not exists public.hr_attendance_vendor_company_maps (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  vendor_company_label text not null,
  campus_id uuid references public.campuses (id),
  mapping_status text not null default 'UNREVIEWED'
    check (mapping_status in ('UNREVIEWED', 'APPROVED', 'REJECTED')),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint hr_attendance_vendor_company_maps_label_uidx
    unique (institution_id, vendor_company_label)
);

create index if not exists hr_attendance_vendor_company_maps_campus_idx
  on public.hr_attendance_vendor_company_maps (institution_id, campus_id);

-- ---------------------------------------------------------------------------
-- Secure original vendor source rows (institution-scoped)
-- ---------------------------------------------------------------------------

create table if not exists public.hr_attendance_source_rows (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  import_batch_id uuid not null references public.hr_attendance_import_batches (id),
  line_number integer not null,
  vendor_employee_code text,
  attendance_date date,
  raw_payload jsonb not null default '{}'::jsonb,
  content_hash text not null,
  ingested_at timestamptz not null default timezone('utc', now()),
  constraint hr_attendance_source_rows_content_hash_uidx
    unique (institution_id, content_hash)
);

create index if not exists hr_attendance_source_rows_batch_idx
  on public.hr_attendance_source_rows (institution_id, import_batch_id, line_number);

-- ---------------------------------------------------------------------------
-- Vendor daily attendance summaries (not payroll-authoritative)
-- ---------------------------------------------------------------------------

create table if not exists public.hr_attendance_daily_summaries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  import_batch_id uuid not null references public.hr_attendance_import_batches (id),
  source_row_id uuid references public.hr_attendance_source_rows (id),
  vendor_employee_code text not null,
  hr_employee_id uuid references public.hr_employees (id),
  attendance_date date not null,
  vendor_employee_name text,
  vendor_department text,
  vendor_designation text,
  vendor_company text,
  vendor_shift text,
  vendor_status text not null,
  in_time_raw text,
  out_time_raw text,
  duration_raw text,
  late_by_raw text,
  early_going_by_raw text,
  ot_raw text,
  punch_records_raw text,
  remark_raw text,
  device_raw text,
  branch_raw text,
  reporting_period_start date,
  reporting_period_end date,
  review_flags jsonb not null default '[]'::jsonb,
  validation_state text not null default 'ACCEPTED'
    check (validation_state in ('ACCEPTED', 'DUPLICATE', 'UNMATCHED', 'INVALID', 'NEEDS_REVIEW')),
  content_hash text not null,
  ingested_at timestamptz not null default timezone('utc', now()),
  constraint hr_attendance_daily_summaries_content_hash_uidx
    unique (institution_id, content_hash)
);

create index if not exists hr_attendance_daily_summaries_employee_date_idx
  on public.hr_attendance_daily_summaries (institution_id, hr_employee_id, attendance_date);

create index if not exists hr_attendance_daily_summaries_vendor_date_idx
  on public.hr_attendance_daily_summaries (institution_id, vendor_employee_code, attendance_date);

create index if not exists hr_attendance_daily_summaries_company_idx
  on public.hr_attendance_daily_summaries (institution_id, vendor_company);

-- Link extracted punches back to a daily summary when direction/time were verified.
alter table public.hr_attendance_raw_events
  add column if not exists daily_summary_id uuid
    references public.hr_attendance_daily_summaries (id);

alter table public.hr_attendance_raw_events
  add column if not exists extraction_method text;

alter table public.hr_attendance_raw_events
  drop constraint if exists hr_attendance_raw_events_extraction_method_chk;

alter table public.hr_attendance_raw_events
  add constraint hr_attendance_raw_events_extraction_method_chk
  check (
    extraction_method is null
    or extraction_method in ('VENDOR_RAW_PUNCH', 'VERIFIED_PUNCH_RECORDS')
  );

-- ---------------------------------------------------------------------------
-- Privileges — least privilege; summaries and source rows are append-oriented
-- ---------------------------------------------------------------------------

revoke all on table public.hr_attendance_vendor_company_maps from public, anon, authenticated;
revoke all on table public.hr_attendance_source_rows from public, anon, authenticated;
revoke all on table public.hr_attendance_daily_summaries from public, anon, authenticated;

grant select, insert, update on table public.hr_attendance_vendor_company_maps to authenticated;
grant select, insert on table public.hr_attendance_source_rows to authenticated;
grant select, insert on table public.hr_attendance_daily_summaries to authenticated;

-- ---------------------------------------------------------------------------
-- RLS — institution isolation; GSA only (same pattern as HR foundation)
-- ---------------------------------------------------------------------------

alter table public.hr_attendance_vendor_company_maps enable row level security;
alter table public.hr_attendance_source_rows enable row level security;
alter table public.hr_attendance_daily_summaries enable row level security;

create policy hr_attendance_vendor_company_maps_institution_all
on public.hr_attendance_vendor_company_maps for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_source_rows_institution_select
on public.hr_attendance_source_rows for select to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_source_rows_institution_insert
on public.hr_attendance_source_rows for insert to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_daily_summaries_institution_select
on public.hr_attendance_daily_summaries for select to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy hr_attendance_daily_summaries_institution_insert
on public.hr_attendance_daily_summaries for insert to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- Source rows and daily summaries are append-only for authenticated clients
-- (no UPDATE/DELETE policies). Company maps remain reviewable via UPDATE.

commit;
