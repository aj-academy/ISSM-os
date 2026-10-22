-- Version 20261024140000. The original 20261024120000 prefix collided with
-- 20261024120000_admissions_intake_ignore_archived_leads.sql, which already
-- owns that history version. The SQL below is unchanged.
--
-- Staff communication overrides and manual-job actor metadata.
--
-- Precedence (application code): explicit staff override, else role default, else deny.
-- Role defaults are not seeded. An empty table preserves Lead Ops Wave 1 access.
-- Counsellors stay denied until an authorized admin writes an override.
--
-- Direct authenticated writes are denied. The service role applies changes only
-- after the application has checked institution role and blocked self-grants.
--
-- Recovery / rollback (do not run while a build that writes these columns is live):
--   drop function if exists public.admissions_suppress_claimed_communication_job(uuid, uuid, text, text);
--   drop function if exists public.admissions_apply_staff_communication_override(uuid, uuid, text, boolean, uuid, text);
--   drop table if exists public.admission_staff_communication_overrides;
--   alter table public.admission_communication_jobs
--     drop column if exists created_by_user_id,
--     drop column if exists manual_stage;
-- Cancelled jobs stay cancelled. A message already accepted by SMTP cannot be recalled.
-- Do not apply this migration to production without a separate approval.

create table if not exists public.admission_staff_communication_overrides (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  staff_user_id uuid not null references public.users (id) on delete restrict,
  capability text not null,
  allowed boolean not null,
  updated_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_staff_communication_overrides_capability_check check (
    capability in (
      'view_history',
      'send_individual',
      'use_templates',
      'write_custom',
      'schedule',
      'cancel_scheduled',
      'send_selected_group',
      'run_bulk',
      'manage_templates',
      'manage_grants'
    )
  ),
  constraint admission_staff_communication_overrides_staff_capability_uidx
    unique (institution_id, staff_user_id, capability)
);

create index if not exists admission_staff_communication_overrides_staff_idx
  on public.admission_staff_communication_overrides (institution_id, staff_user_id);

create trigger admission_staff_communication_overrides_set_updated_at
before update on public.admission_staff_communication_overrides
for each row execute function public.set_updated_at();

alter table public.admission_staff_communication_overrides enable row level security;
alter table public.admission_staff_communication_overrides force row level security;
revoke all on table public.admission_staff_communication_overrides from public, anon, authenticated;

create policy admission_staff_communication_overrides_select
  on public.admission_staff_communication_overrides
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      staff_user_id = public.current_app_user_id()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.admission_staff_communication_overrides to authenticated;

comment on table public.admission_staff_communication_overrides is
  'Per-staff communication overrides. Explicit rows beat role defaults. No insert/update/delete policy: authenticated clients cannot self-grant.';

alter table public.admission_communication_jobs
  add column if not exists created_by_user_id uuid references public.users (id) on delete restrict,
  add column if not exists manual_stage text;

alter table public.admission_communication_jobs
  drop constraint if exists admission_communication_jobs_manual_stage_check;

alter table public.admission_communication_jobs
  add constraint admission_communication_jobs_manual_stage_check check (
    manual_stage is null
    or manual_stage in ('LEAD', 'APPLICATION', 'MET', 'INTERVIEW', 'OFFER', 'ADMISSION')
  );

create index if not exists admission_communication_jobs_manual_actor_pending_idx
  on public.admission_communication_jobs (institution_id, created_by_user_id, status)
  where trigger_source = 'MANUAL' and status = 'PENDING';

comment on column public.admission_communication_jobs.created_by_user_id is
  'Trusted server actor for a manual job. Null automation jobs are not student-record grants.';

-- Upsert one override and, when asked, cancel that actor's pending manual
-- student-record jobs in the same transaction. Does not touch AUTOMATION,
-- REMINDER, diagnostic, or other staff jobs. PROCESSING / SENT rows are counted
-- and left in place: a claimed or provider-accepted message is not recalled.
create or replace function public.admissions_apply_staff_communication_override(
  p_institution_id uuid,
  p_staff_user_id uuid,
  p_capability text,
  p_allowed boolean,
  p_updated_by uuid,
  p_cancel_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cancelled integer := 0;
  v_processing integer := 0;
  v_accepted integer := 0;
begin
  if p_institution_id is null or p_staff_user_id is null or p_updated_by is null then
    raise exception 'INVALID_GRANT' using errcode = '22023';
  end if;
  if p_cancel_mode not in ('NONE', 'ALL_PENDING', 'FUTURE_ONLY') then
    raise exception 'INVALID_CANCEL_MODE' using errcode = '22023';
  end if;
  if p_capability not in (
    'view_history', 'send_individual', 'use_templates', 'write_custom', 'schedule',
    'cancel_scheduled', 'send_selected_group', 'run_bulk', 'manage_templates', 'manage_grants'
  ) then
    raise exception 'INVALID_CAPABILITY' using errcode = '22023';
  end if;

  insert into public.admission_staff_communication_overrides (
    institution_id, staff_user_id, capability, allowed, updated_by
  )
  values (
    p_institution_id, p_staff_user_id, p_capability, p_allowed, p_updated_by
  )
  on conflict (institution_id, staff_user_id, capability)
  do update set
    allowed = excluded.allowed,
    updated_by = excluded.updated_by,
    updated_at = now();

  if p_cancel_mode <> 'NONE' then
    update public.admission_communication_jobs j
    set status = 'CANCELLED',
        claim_token = null,
        last_error_category = 'PERMISSION_REVOKED',
        last_error_message = 'Cancelled because the sender''s communication permission was revoked.',
        updated_at = now()
    where j.institution_id = p_institution_id
      and j.created_by_user_id = p_staff_user_id
      and j.trigger_source = 'MANUAL'
      and j.status = 'PENDING'
      and j.claim_token is null
      and j.idempotency_key like 'student-record:%'
      and (
        p_cancel_mode = 'ALL_PENDING'
        or j.scheduled_for > now()
      );
    get diagnostics v_cancelled = row_count;
  end if;

  select count(*)::integer into v_processing
  from public.admission_communication_jobs j
  where j.institution_id = p_institution_id
    and j.created_by_user_id = p_staff_user_id
    and j.trigger_source = 'MANUAL'
    and j.status = 'PROCESSING'
    and j.idempotency_key like 'student-record:%';

  select count(*)::integer into v_accepted
  from public.admission_communication_jobs j
  where j.institution_id = p_institution_id
    and j.created_by_user_id = p_staff_user_id
    and j.trigger_source = 'MANUAL'
    and j.status in ('SENT', 'DELIVERED', 'READ')
    and j.idempotency_key like 'student-record:%'
    and j.sent_at is not null
    and j.sent_at >= now() - interval '15 minutes';

  return jsonb_build_object(
    'cancelled', v_cancelled,
    'processing', v_processing,
    'provider_accepted', v_accepted
  );
end;
$$;

-- Worker handoff boundary: only a job still PROCESSING under this claim token
-- can be suppressed. Once admissions_complete_communication_job marks SENT,
-- the provider has accepted it and it cannot be recalled.
create or replace function public.admissions_suppress_claimed_communication_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_category text,
  p_message text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := case
    when p_category in (
      'PERMISSION_REVOKED', 'ASSIGNMENT_CHANGED', 'STAGE_INVALID',
      'RECIPIENT_INVALID', 'ACTOR_UNKNOWN', 'NOT_DUE', 'DUPLICATE'
    ) then p_category
    else 'ACTOR_UNKNOWN'
  end;
begin
  update public.admission_communication_jobs j
  set status = 'CANCELLED',
      claim_token = null,
      next_attempt_at = null,
      last_error_category = v_category,
      last_error_message = left(coalesce(p_message, ''), 500),
      updated_at = now()
  where j.id = p_job_id
    and j.status = 'PROCESSING'
    and j.claim_token = p_claim_token
    and j.trigger_source = 'MANUAL'
    and j.idempotency_key like 'student-record:%';
  return found;
end;
$$;

revoke all on function public.admissions_apply_staff_communication_override(uuid, uuid, text, boolean, uuid, text)
  from public, anon, authenticated;
revoke all on function public.admissions_suppress_claimed_communication_job(uuid, uuid, text, text)
  from public, anon, authenticated;

grant execute on function public.admissions_apply_staff_communication_override(uuid, uuid, text, boolean, uuid, text)
  to service_role;
grant execute on function public.admissions_suppress_claimed_communication_job(uuid, uuid, text, text)
  to service_role;
