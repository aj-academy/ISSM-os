-- CRM Operations: Follow-up lifecycle + Calls + Tasks
-- Additive. Does not redesign admission_leads core lifecycle.

-- ---------------------------------------------------------------------------
-- Extend admission_lead_followups for operational workflow
-- Existing rows remain historical COMPLETED logs.
-- ---------------------------------------------------------------------------
alter table public.admission_lead_followups
  add column if not exists status text,
  add column if not exists due_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid references public.users (id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.users (id) on delete set null,
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by uuid references public.users (id) on delete set null;

update public.admission_lead_followups
set
  status = coalesce(status, 'COMPLETED'),
  due_at = coalesce(due_at, next_follow_up_at, occurred_at),
  completed_at = coalesce(completed_at, occurred_at, created_at),
  updated_at = coalesce(updated_at, created_at)
where status is null
   or due_at is null
   or completed_at is null
   or updated_at is null;

alter table public.admission_lead_followups
  alter column status set default 'OPEN',
  alter column status set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;

alter table public.admission_lead_followups
  drop constraint if exists admission_lead_followups_status_check;

alter table public.admission_lead_followups
  add constraint admission_lead_followups_status_check check (
    status in ('OPEN', 'COMPLETED', 'CANCELLED')
  );

alter table public.admission_lead_followups
  drop constraint if exists admission_lead_followups_terminal_consistency_check;

alter table public.admission_lead_followups
  add constraint admission_lead_followups_terminal_consistency_check check (
    (status = 'OPEN' and completed_at is null and cancelled_at is null)
    or (status = 'COMPLETED' and cancelled_at is null)
    or (status = 'CANCELLED' and completed_at is null)
  );

create index if not exists admission_lead_followups_open_due_idx
  on public.admission_lead_followups (institution_id, due_at)
  where status = 'OPEN';

create index if not exists admission_lead_followups_lead_status_idx
  on public.admission_lead_followups (lead_id, status, due_at);

-- Allow writers to update follow-ups (reschedule / complete / cancel)
grant update on table public.admission_lead_followups to authenticated;

drop policy if exists admission_lead_followups_update_writer on public.admission_lead_followups;
create policy admission_lead_followups_update_writer
  on public.admission_lead_followups for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

-- Soften insert trigger: OPEN scheduled follow-ups still blocked on terminal leads
create or replace function public.admission_lead_followups_guard_lead()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.admission_leads
  where id = new.lead_id
    and institution_id = new.institution_id;

  if v_status is null then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;
  if v_status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    raise exception 'ADMISSIONS_VALIDATION: follow-ups cannot be added to terminal leads';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Call logging (no telephony)
-- ---------------------------------------------------------------------------
create table public.admission_lead_calls (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  staff_user_id uuid not null references public.users (id) on delete restrict,
  called_at timestamptz not null default now(),
  outcome text not null,
  duration_seconds integer,
  remarks text,
  created_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint admission_lead_calls_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_calls_outcome_check check (
    outcome in ('ATTEMPTED', 'CONNECTED', 'NO_ANSWER', 'BUSY', 'CALLBACK_REQUESTED')
  ),
  constraint admission_lead_calls_duration_check check (
    duration_seconds is null or duration_seconds >= 0
  )
);

create index admission_lead_calls_lead_called_idx
  on public.admission_lead_calls (lead_id, called_at desc);

create index admission_lead_calls_inst_called_idx
  on public.admission_lead_calls (institution_id, called_at desc);

alter table public.admission_lead_calls enable row level security;
alter table public.admission_lead_calls force row level security;
revoke all on table public.admission_lead_calls from public, anon, authenticated;

create policy admission_lead_calls_select
  on public.admission_lead_calls for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_calls_insert
  on public.admission_lead_calls for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and staff_user_id = auth.uid()
  );

grant select, insert on table public.admission_lead_calls to authenticated;

-- ---------------------------------------------------------------------------
-- Lightweight CRM tasks
-- ---------------------------------------------------------------------------
create table public.admission_crm_tasks (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid,
  title text not null,
  description text,
  assigned_to_user_id uuid not null references public.users (id) on delete restrict,
  due_at timestamptz,
  status text not null default 'OPEN',
  completed_at timestamptz,
  completed_by uuid references public.users (id) on delete set null,
  created_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete set null,
  constraint admission_crm_tasks_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_crm_tasks_title_not_blank check (length(btrim(title)) > 0),
  constraint admission_crm_tasks_status_check check (
    status in ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')
  ),
  constraint admission_crm_tasks_terminal_consistency_check check (
    (status in ('OPEN', 'IN_PROGRESS') and completed_at is null)
    or (status = 'COMPLETED' and completed_at is not null)
    or (status = 'CANCELLED')
  )
);

create index admission_crm_tasks_assignee_due_idx
  on public.admission_crm_tasks (institution_id, assigned_to_user_id, due_at)
  where status in ('OPEN', 'IN_PROGRESS');

create index admission_crm_tasks_lead_idx
  on public.admission_crm_tasks (lead_id, status)
  where lead_id is not null;

alter table public.admission_crm_tasks enable row level security;
alter table public.admission_crm_tasks force row level security;
revoke all on table public.admission_crm_tasks from public, anon, authenticated;

create policy admission_crm_tasks_select
  on public.admission_crm_tasks for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
    and (
      public.is_admissions_lead_ops_manager()
      or assigned_to_user_id = auth.uid()
      or created_by = auth.uid()
    )
  );

create policy admission_crm_tasks_insert
  on public.admission_crm_tasks for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and (
      public.is_admissions_lead_ops_manager()
      or assigned_to_user_id = auth.uid()
    )
  );

create policy admission_crm_tasks_update
  on public.admission_crm_tasks for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and (
      public.is_admissions_lead_ops_manager()
      or assigned_to_user_id = auth.uid()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and (
      public.is_admissions_lead_ops_manager()
      or assigned_to_user_id = auth.uid()
    )
  );

grant select, insert, update on table public.admission_crm_tasks to authenticated;

-- Idempotent complete follow-up
create or replace function public.admissions_complete_lead_followup(
  p_followup_id uuid,
  p_outcome text,
  p_remarks text default null
)
returns public.admission_lead_followups
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_lead_followups%rowtype;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_row
  from public.admission_lead_followups
  where id = p_followup_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;

  if v_row.status = 'COMPLETED' then
    return v_row;
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'ADMISSIONS_VALIDATION: only open follow-ups can be completed';
  end if;

  update public.admission_lead_followups
  set status = 'COMPLETED',
      outcome = coalesce(nullif(btrim(coalesce(p_outcome, '')), ''), outcome, 'Completed'),
      summary = case
        when p_remarks is not null and length(btrim(p_remarks)) > 0
          then btrim(p_remarks)
        else summary
      end,
      completed_at = now(),
      completed_by = auth.uid(),
      updated_at = now(),
      updated_by = auth.uid()
  where id = p_followup_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admissions_complete_lead_followup(uuid, text, text) from public, anon;
grant execute on function public.admissions_complete_lead_followup(uuid, text, text) to authenticated;

-- Idempotent complete task
create or replace function public.admissions_complete_crm_task(p_task_id uuid)
returns public.admission_crm_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_crm_tasks%rowtype;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_row
  from public.admission_crm_tasks
  where id = p_task_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;

  if v_row.status = 'COMPLETED' then
    return v_row;
  end if;
  if v_row.status not in ('OPEN', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_VALIDATION: only open tasks can be completed';
  end if;
  if not public.is_admissions_lead_ops_manager()
     and v_row.assigned_to_user_id is distinct from auth.uid() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  update public.admission_crm_tasks
  set status = 'COMPLETED',
      completed_at = now(),
      completed_by = auth.uid(),
      updated_at = now(),
      updated_by = auth.uid()
  where id = p_task_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admissions_complete_crm_task(uuid) from public, anon;
grant execute on function public.admissions_complete_crm_task(uuid) to authenticated;
