-- WhatsApp security foundation (W1).
-- Additive only: consent/opt-out preferences + cancel helper for disabled messaging.
-- Does not enable journeys, does not send messages, does not rewrite history.

-- ---------------------------------------------------------------------------
-- 1. Per-lead WhatsApp consent / opt-out (institution-scoped)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_consent (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  status text not null default 'UNKNOWN',
  source text not null default 'STAFF',
  evidence text,
  consented_at timestamptz,
  opted_out_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_whatsapp_consent_status_check check (
    status in ('UNKNOWN', 'GRANTED', 'DENIED', 'OPTED_OUT')
  ),
  constraint admission_whatsapp_consent_source_check check (
    source in (
      'STAFF',
      'WEB_FORM',
      'IMPORT',
      'INBOUND_OPT_IN',
      'KEYWORD_OPT_OUT',
      'META_USER_PREFERENCE',
      'SYSTEM'
    )
  ),
  constraint admission_whatsapp_consent_evidence_len check (
    evidence is null or char_length(evidence) <= 2000
  ),
  constraint admission_whatsapp_consent_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_whatsapp_consent_inst_lead_uidx unique (institution_id, lead_id)
);

create index if not exists admission_whatsapp_consent_inst_status_idx
  on public.admission_whatsapp_consent (institution_id, status);

create trigger admission_whatsapp_consent_set_updated_at
before update on public.admission_whatsapp_consent
for each row execute function public.set_updated_at();

alter table public.admission_whatsapp_consent enable row level security;
alter table public.admission_whatsapp_consent force row level security;
revoke all on table public.admission_whatsapp_consent from public, anon;
revoke all on table public.admission_whatsapp_consent from authenticated;

create policy admission_whatsapp_consent_select
  on public.admission_whatsapp_consent for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_whatsapp_consent_insert
  on public.admission_whatsapp_consent for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  );

create policy admission_whatsapp_consent_update
  on public.admission_whatsapp_consent for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  );

-- No authenticated DELETE — opt-out is durable; service-role only for purge workflows.
grant select, insert, update on table public.admission_whatsapp_consent to authenticated;

-- Workers evaluate consent via service-role (bypasses RLS; still needs table GRANTs).
grant select, insert, update on table public.admission_whatsapp_consent to service_role;

comment on table public.admission_whatsapp_consent is
  'Durable WhatsApp consent/opt-out per lead. GRANTED required before outbound template sends.';

-- ---------------------------------------------------------------------------
-- 2. Cancel PENDING WhatsApp jobs when messaging is disabled (service-role)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_cancel_pending_whatsapp_jobs(
  p_institution_id uuid,
  p_reason text default 'CHANNEL_DISABLED'
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_reason text := left(coalesce(nullif(trim(p_reason), ''), 'CHANNEL_DISABLED'), 120);
begin
  if p_institution_id is null then
    raise exception 'INSTITUTION_REQUIRED';
  end if;

  update public.admission_communication_jobs
  set
    status = 'CANCELLED',
    claim_token = null,
    next_attempt_at = null,
    last_error_category = v_reason,
    last_error_message = left('WhatsApp messaging disabled: ' || v_reason, 500),
    updated_at = now()
  where institution_id = p_institution_id
    and channel = 'WHATSAPP'
    and status = 'PENDING';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admissions_cancel_pending_whatsapp_jobs(uuid, text)
  from public, anon, authenticated;
grant execute on function public.admissions_cancel_pending_whatsapp_jobs(uuid, text)
  to service_role;

comment on function public.admissions_cancel_pending_whatsapp_jobs(uuid, text) is
  'Service-role only. Cancels PENDING WhatsApp jobs when channel/live kill switch is off.';
