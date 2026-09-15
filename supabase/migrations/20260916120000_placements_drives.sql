-- ISSM College OS
-- Placement Phase 2: Drive Master
-- Additive only. Does not modify Phase 1 Company Master migration.
-- Does not create eligibility, student registration, offers, or Placement staff roles.

-- Composite uniqueness so a drive cannot reference a company from another institution.
create unique index if not exists placement_companies_id_institution_uidx
  on public.placement_companies (id, institution_id);

create table public.placement_drives (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  company_id uuid not null references public.placement_companies (id) on delete restrict,
  drive_code text not null,
  title text not null,
  job_role text not null,
  job_description text,
  employment_type text not null,
  ctc_min numeric(12, 2),
  ctc_max numeric(12, 2),
  ctc_currency text not null default 'INR',
  job_location text not null,
  work_mode text not null,
  registration_opens_at timestamptz,
  registration_deadline timestamptz,
  drive_start_at timestamptz,
  drive_end_at timestamptz,
  status text not null default 'DRAFT',
  internal_notes text,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_drives_company_institution_fkey
    foreign key (company_id, institution_id)
    references public.placement_companies (id, institution_id)
    on delete restrict,
  constraint placement_drives_status_check check (
    status in (
      'DRAFT',
      'OPEN',
      'REGISTRATION_CLOSED',
      'IN_PROGRESS',
      'COMPLETED',
      'CANCELLED'
    )
  ),
  constraint placement_drives_employment_type_check check (
    employment_type in (
      'FULL_TIME',
      'INTERNSHIP',
      'INTERNSHIP_TO_FULL_TIME',
      'APPRENTICESHIP',
      'CONTRACT'
    )
  ),
  constraint placement_drives_work_mode_check check (
    work_mode in ('ONSITE', 'HYBRID', 'REMOTE')
  ),
  constraint placement_drives_currency_check check (ctc_currency = 'INR'),
  constraint placement_drives_code_not_blank check (length(btrim(drive_code)) > 0),
  constraint placement_drives_title_not_blank check (length(btrim(title)) > 0),
  constraint placement_drives_role_not_blank check (length(btrim(job_role)) > 0),
  constraint placement_drives_location_not_blank check (length(btrim(job_location)) > 0),
  constraint placement_drives_ctc_min_check check (ctc_min is null or ctc_min >= 0),
  constraint placement_drives_ctc_max_check check (ctc_max is null or ctc_max >= 0),
  constraint placement_drives_ctc_range_check check (
    ctc_min is null or ctc_max is null or ctc_max >= ctc_min
  ),
  constraint placement_drives_registration_window_check check (
    registration_opens_at is null
    or registration_deadline is null
    or registration_deadline > registration_opens_at
  ),
  constraint placement_drives_start_after_deadline_check check (
    drive_start_at is null
    or registration_deadline is null
    or drive_start_at >= registration_deadline
  ),
  constraint placement_drives_end_after_start_check check (
    drive_end_at is null
    or drive_start_at is null
    or drive_end_at >= drive_start_at
  ),
  constraint placement_drives_cancelled_reason_check check (
    status <> 'CANCELLED'
    or (
      cancellation_reason is not null
      and length(btrim(cancellation_reason)) > 0
    )
  )
);

create unique index placement_drives_institution_code_uidx
  on public.placement_drives (institution_id, lower(btrim(drive_code)));
create index placement_drives_institution_status_idx
  on public.placement_drives (institution_id, status);
create index placement_drives_institution_company_idx
  on public.placement_drives (institution_id, company_id);
create index placement_drives_institution_updated_idx
  on public.placement_drives (institution_id, updated_at desc);
create index placement_drives_registration_deadline_idx
  on public.placement_drives (institution_id, registration_deadline);

create trigger placement_drives_set_updated_at
before update on public.placement_drives
for each row execute function public.set_updated_at();

comment on table public.placement_drives is
  'Placement Drive Master. Super Admin manage only in Phase 2. Students have no direct table access until eligibility exists.';
comment on column public.placement_drives.internal_notes is
  'Placement/Admin-private. Must not be exposed to students.';
comment on column public.placement_drives.status is
  'Controlled lifecycle. OPEN does not send student invitations in Phase 2.';

revoke all on table public.placement_drives from public, anon, authenticated;
grant select, insert, update on table public.placement_drives to authenticated;

alter table public.placement_drives enable row level security;
alter table public.placement_drives force row level security;

create policy placement_drives_select_super_admin
on public.placement_drives
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drives_insert_super_admin
on public.placement_drives
for insert
to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drives_update_super_admin
on public.placement_drives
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
