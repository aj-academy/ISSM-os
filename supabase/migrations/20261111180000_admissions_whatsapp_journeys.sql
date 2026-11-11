-- WhatsApp admissions journeys (W5).
-- Additive config only. All journeys default DISABLED.
-- Does not enable live WhatsApp sending. Does not seed Meta-approved template names as live.

create table if not exists public.admission_whatsapp_journey_configs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  journey_key text not null,
  enabled boolean not null default false,
  template_id uuid,
  delay_seconds integer not null default 0,
  max_follow_ups integer not null default 1,
  office_hours_only boolean not null default true,
  office_hours_start smallint not null default 9,
  office_hours_end smallint not null default 18,
  automation_rule_id uuid,
  last_error_summary text,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_whatsapp_journey_configs_key_check check (
    journey_key in (
      'NEW_LEAD_ACK',
      'NEW_LEAD_COUNSELLOR_ASSIGNED',
      'COUNSELLOR_FOLLOW_UP_REMINDER',
      'NO_RESPONSE_FOLLOW_UP',
      'APPLICATION_STARTED_REMINDER',
      'INCOMPLETE_APPLICATION_REMINDER',
      'MISSING_DOCUMENT_REMINDER',
      'INTERVIEW_INVITATION',
      'INTERVIEW_REMINDER',
      'APPLICATION_STATUS_UPDATE',
      'ADMISSION_CONFIRMATION',
      'FINAL_NO_RESPONSE_ESCALATION'
    )
  ),
  constraint admission_whatsapp_journey_configs_delay_check check (
    delay_seconds >= 0 and delay_seconds <= 604800
  ),
  constraint admission_whatsapp_journey_configs_max_follow_ups_check check (
    max_follow_ups >= 0 and max_follow_ups <= 10
  ),
  constraint admission_whatsapp_journey_configs_hours_check check (
    office_hours_start >= 0 and office_hours_start <= 23
    and office_hours_end >= 1 and office_hours_end <= 24
    and office_hours_start < office_hours_end
  ),
  constraint admission_whatsapp_journey_configs_error_len check (
    last_error_summary is null or char_length(last_error_summary) <= 500
  ),
  constraint admission_whatsapp_journey_configs_inst_key_uidx
    unique (institution_id, journey_key),
  constraint admission_whatsapp_journey_configs_template_fkey
    foreign key (template_id, institution_id)
    references public.admission_communication_templates (id, institution_id)
    on delete set null,
  constraint admission_whatsapp_journey_configs_rule_fkey
    foreign key (automation_rule_id, institution_id)
    references public.admission_automation_rules (id, institution_id)
    on delete set null
);

create index if not exists admission_whatsapp_journey_configs_inst_enabled_idx
  on public.admission_whatsapp_journey_configs (institution_id, enabled);

create trigger admission_whatsapp_journey_configs_set_updated_at
before update on public.admission_whatsapp_journey_configs
for each row execute function public.set_updated_at();

alter table public.admission_whatsapp_journey_configs enable row level security;
alter table public.admission_whatsapp_journey_configs force row level security;
revoke all on table public.admission_whatsapp_journey_configs from public, anon;
revoke all on table public.admission_whatsapp_journey_configs from authenticated;

create policy admission_whatsapp_journey_configs_select
  on public.admission_whatsapp_journey_configs for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_whatsapp_journey_configs_write
  on public.admission_whatsapp_journey_configs for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_whatsapp_journey_configs to authenticated;
grant select, insert, update, delete on table public.admission_whatsapp_journey_configs to service_role;

comment on table public.admission_whatsapp_journey_configs is
  'Per-institution WhatsApp/automation journey switches. Default enabled=false. Never implies live Meta sending.';

-- Cancel pending journey-tagged jobs for a lead after reply, opt-out, or lifecycle change.
-- Covers student WhatsApp and internal EMAIL escalations tagged with whatsapp_journey_key.
create or replace function public.admissions_cancel_whatsapp_journey_jobs(
  p_institution_id uuid,
  p_lead_id uuid,
  p_reason text default 'JOURNEY_CANCELLED',
  p_cancel_reply_sensitive_only boolean default false,
  p_journey_keys text[] default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_reason text := left(coalesce(nullif(trim(p_reason), ''), 'JOURNEY_CANCELLED'), 120);
begin
  if p_institution_id is null or p_lead_id is null then
    raise exception 'INSTITUTION_AND_LEAD_REQUIRED';
  end if;

  update public.admission_communication_jobs j
  set
    status = 'CANCELLED',
    claim_token = null,
    next_attempt_at = null,
    last_error_category = v_reason,
    last_error_message = left('Cancelled by WhatsApp journey policy: ' || v_reason, 500),
    updated_at = now()
  from public.admission_automation_rules r
  where j.institution_id = p_institution_id
    and j.lead_id = p_lead_id
    and j.channel in ('WHATSAPP', 'EMAIL')
    and j.status = 'PENDING'
    and j.rule_id = r.id
    and r.institution_id = p_institution_id
    and coalesce(r.conditions ? 'whatsapp_journey_key', false)
    and (
      p_journey_keys is null
      or coalesce(r.conditions->>'whatsapp_journey_key', '') = any (p_journey_keys)
    )
    and (
      p_cancel_reply_sensitive_only = false
      or coalesce((r.conditions->>'whatsapp_cancel_on_inbound_reply')::boolean, false) = true
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admissions_cancel_whatsapp_journey_jobs(uuid, uuid, text, boolean, text[])
  from public, anon, authenticated;
grant execute on function public.admissions_cancel_whatsapp_journey_jobs(uuid, uuid, text, boolean, text[])
  to service_role;

comment on function public.admissions_cancel_whatsapp_journey_jobs(uuid, uuid, text, boolean, text[]) is
  'Service-role only. Cancels pending journey-tagged WHATSAPP/EMAIL jobs. Optional journey-key filter.';
