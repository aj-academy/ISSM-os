-- Soft-delete retention for college Lead Command Desk.
-- Deleted leads leave active CRM queues but are retained for Super Admin review.

alter table public.admission_leads
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.users (id) on delete set null;

create index if not exists admission_leads_institution_active_idx
  on public.admission_leads (institution_id, created_at desc)
  where deleted_at is null;

comment on column public.admission_leads.deleted_at is
  'Soft-delete timestamp. Null = active CRM lead. Set when staff deletes from Command Desk.';

create table if not exists public.admission_deleted_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  lead_number text not null,
  display_name text not null,
  mobile text,
  email text,
  source text,
  status_before text not null,
  assigned_to_user_id uuid,
  assigned_to_name text,
  programme_id uuid,
  admission_program_offering_id uuid,
  snapshot jsonb not null default '{}'::jsonb,
  deleted_by uuid references public.users (id) on delete set null,
  deleted_by_name text,
  deleted_at timestamptz not null default now(),
  constraint admission_deleted_leads_lead_unique unique (lead_id),
  constraint admission_deleted_leads_name_not_blank check (length(btrim(display_name)) > 0),
  constraint admission_deleted_leads_number_not_blank check (length(btrim(lead_number)) > 0)
);

create index if not exists admission_deleted_leads_inst_deleted_idx
  on public.admission_deleted_leads (institution_id, deleted_at desc);

create index if not exists admission_deleted_leads_deleted_at_idx
  on public.admission_deleted_leads (deleted_at desc);

comment on table public.admission_deleted_leads is
  'Retention archive of CRM leads deleted from Lead Command Desk. Visible to Super Admin.';

alter table public.admission_deleted_leads enable row level security;
alter table public.admission_deleted_leads force row level security;
revoke all on table public.admission_deleted_leads from public, anon, authenticated;

-- Admissions writers may insert/select their institution archive rows.
create policy admission_deleted_leads_select_writer
  on public.admission_deleted_leads for select to authenticated
  using (
    public.is_global_super_admin()
    or (
      institution_id = public.current_app_user_institution_id()
      and public.is_admissions_leads_writer()
    )
  );

create policy admission_deleted_leads_insert_writer
  on public.admission_deleted_leads for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

grant select, insert on table public.admission_deleted_leads to authenticated;
