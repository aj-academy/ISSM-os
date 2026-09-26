-- Admissions MIS support: CRM activity events + reporting indexes
-- Additive only.

-- Durable CRM timeline events (follow-up lifecycle, etc.)
create table if not exists public.admission_lead_crm_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  event_type text not null,
  followup_id uuid references public.admission_lead_followups (id) on delete set null,
  call_id uuid references public.admission_lead_calls (id) on delete set null,
  task_id uuid references public.admission_crm_tasks (id) on delete set null,
  from_value text,
  to_value text,
  remarks text,
  performed_by uuid references public.users (id) on delete set null,
  performed_at timestamptz not null default now(),
  constraint admission_lead_crm_events_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_crm_events_type_check check (
    event_type in (
      'FOLLOW_UP_CREATED',
      'FOLLOW_UP_RESCHEDULED',
      'FOLLOW_UP_COMPLETED',
      'FOLLOW_UP_CANCELLED',
      'CALL_LOGGED',
      'TASK_CREATED',
      'TASK_COMPLETED',
      'TASK_CANCELLED'
    )
  )
);

create index if not exists admission_lead_crm_events_lead_idx
  on public.admission_lead_crm_events (lead_id, performed_at desc);

create index if not exists admission_lead_crm_events_inst_performed_idx
  on public.admission_lead_crm_events (institution_id, performed_at desc);

alter table public.admission_lead_crm_events enable row level security;
alter table public.admission_lead_crm_events force row level security;
revoke all on table public.admission_lead_crm_events from public, anon;

drop policy if exists admission_lead_crm_events_select on public.admission_lead_crm_events;
create policy admission_lead_crm_events_select
  on public.admission_lead_crm_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

drop policy if exists admission_lead_crm_events_insert on public.admission_lead_crm_events;
create policy admission_lead_crm_events_insert
  on public.admission_lead_crm_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

grant select, insert on table public.admission_lead_crm_events to authenticated;

-- Reporting-friendly indexes (justified for filtered aggregates)
create index if not exists admission_leads_institution_created_idx
  on public.admission_leads (institution_id, created_at desc);

create index if not exists admission_leads_institution_source_created_idx
  on public.admission_leads (institution_id, source, created_at desc);

create index if not exists admission_leads_institution_assignee_created_idx
  on public.admission_leads (institution_id, assigned_to_user_id, created_at desc)
  where assigned_to_user_id is not null;

create index if not exists admission_selection_decisions_inst_decision_idx
  on public.admission_selection_decisions (institution_id, decision, created_at desc);

create index if not exists admission_lead_assignment_events_inst_performed_idx
  on public.admission_lead_assignment_events (institution_id, performed_at desc);
