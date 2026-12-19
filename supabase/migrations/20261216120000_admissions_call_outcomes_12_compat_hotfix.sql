-- [NIKHILESH] P0 — Admissions call outcome frontend/database compatibility hotfix.
-- Backward-compatible forward migration expanding admission_lead_calls_outcome_check
-- and public.admissions_crm_log_call validation to all 12 canonical call outcomes
-- defined in src/types/admissions.ts.
--
-- Preserves:
-- - Existing RPC signature, SECURITY DEFINER, search_path, and role grants
-- - Authentication, institution scope, assigned-only lead access, REAL/TEST scope isolation
-- - Audit events (LEAD_CALL_LOGGED, FOLLOWUP_SCHEDULED) and CRM timeline events
-- - Client request idempotency (client_request_id)
-- - Status transition policy: only CONNECTED and INTERESTED auto-advance NEW -> CONTACTED;
--   disconnected, unanswered, busy, voicemail, switched-off, wrong-number and not-interested
--   calls never auto-mark a lead as CONTACTED
-- - Follow-up creation for CALLBACK_REQUESTED, FOLLOW_UP_REQUIRED, or explicit p_create_followup

alter table public.admission_lead_calls
  drop constraint if exists admission_lead_calls_outcome_check;

alter table public.admission_lead_calls
  add constraint admission_lead_calls_outcome_check check (
    outcome in (
      'ATTEMPTED',
      'CONNECTED',
      'NO_ANSWER',
      'BUSY',
      'CALLBACK_REQUESTED',
      'VOICEMAIL',
      'NOT_INTERESTED',
      'INTERESTED',
      'WRONG_NUMBER',
      'FOLLOW_UP_REQUIRED',
      'CALL_DISCONNECTED',
      'SWITCH_OFF'
    )
  );

create or replace function public.admissions_crm_log_call(
  p_lead_id uuid,
  p_outcome text,
  p_called_at timestamptz default null,
  p_duration_seconds integer default null,
  p_remarks text default null,
  p_create_followup boolean default false,
  p_followup_due_at timestamptz default null,
  p_followup_summary text default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_lead public.admission_leads%rowtype;
  v_call public.admission_lead_calls%rowtype;
  v_followup public.admission_lead_followups%rowtype;
  v_ev_call public.admission_lead_crm_events%rowtype;
  v_ev_status public.admission_lead_crm_events%rowtype;
  v_ev_fu public.admission_lead_crm_events%rowtype;
  v_events jsonb := '[]'::jsonb;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_called_at timestamptz := coalesce(p_called_at, now());
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
  v_need_followup boolean := coalesce(p_create_followup, false)
    or p_outcome in ('CALLBACK_REQUESTED', 'FOLLOW_UP_REQUIRED');
  v_next_status text;
  v_next_fu_at timestamptz;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if p_outcome not in (
    'ATTEMPTED',
    'CONNECTED',
    'NO_ANSWER',
    'BUSY',
    'CALLBACK_REQUESTED',
    'VOICEMAIL',
    'NOT_INTERESTED',
    'INTERESTED',
    'WRONG_NUMBER',
    'FOLLOW_UP_REQUIRED',
    'CALL_DISCONNECTED',
    'SWITCH_OFF'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: invalid call outcome';
  end if;
  if p_duration_seconds is not null and (p_duration_seconds < 0 or p_duration_seconds > 86400) then
    raise exception 'ADMISSIONS_VALIDATION: invalid call duration';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  -- Idempotency check
  if v_req_id is not null then
    select * into v_call
    from public.admission_lead_calls
    where institution_id = v_inst
      and client_request_id = v_req_id
    limit 1;
    if found then
      if v_call.lead_id is distinct from p_lead_id then
        raise exception 'ADMISSIONS_CONFLICT: duplicate client request id for another lead';
      end if;
      select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('performed_by_name', v_actor_name) order by e.performed_at desc), '[]'::jsonb)
      into v_events
      from public.admission_lead_crm_events e
      where e.institution_id = v_inst and e.client_request_id = v_req_id;

      select * into v_followup
      from public.admission_lead_followups
      where institution_id = v_inst and client_request_id = v_req_id || ':followup'
      limit 1;

      return jsonb_build_object(
        'call', to_jsonb(v_call),
        'staff_name', v_actor_name,
        'lead_status', v_lead.status,
        'next_follow_up_at', v_lead.next_follow_up_at,
        'created_followup', case when v_followup.id is not null then to_jsonb(v_followup) else null end,
        'crm_events', v_events,
        'idempotent_replay', true
      );
    end if;
  end if;

  if v_need_followup and p_followup_due_at is null then
    raise exception 'ADMISSIONS_VALIDATION: Follow-up due date/time is required for this call outcome.';
  end if;
  if v_need_followup and v_lead.status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    raise exception 'ADMISSIONS_VALIDATION: Follow-ups cannot be scheduled on terminal leads.';
  end if;

  insert into public.admission_lead_calls (
    institution_id, lead_id, staff_user_id, called_at, outcome,
    duration_seconds, remarks, created_by, scope_id, client_request_id
  ) values (
    v_inst, p_lead_id, v_uid, v_called_at, p_outcome,
    p_duration_seconds, v_remarks, v_uid, v_scope, v_req_id
  )
  returning * into v_call;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, call_id, to_value, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, 'CALL_LOGGED', v_call.id, p_outcome, v_remarks, v_uid, v_req_id
  )
  returning * into v_ev_call;
  v_events := v_events || jsonb_build_array(to_jsonb(v_ev_call) || jsonb_build_object('performed_by_name', v_actor_name));

  v_next_status := v_lead.status;
  v_next_fu_at := v_lead.next_follow_up_at;

  if p_outcome in ('CONNECTED', 'INTERESTED') and v_lead.status = 'NEW' then
    update public.admission_leads
    set status = 'CONTACTED', updated_by = v_uid, updated_at = now()
    where id = p_lead_id and institution_id = v_inst;
    v_next_status := 'CONTACTED';

    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, from_value, to_value, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'STATUS_CHANGED', 'NEW', 'CONTACTED',
      'Auto-advanced after connected call.', v_uid, v_req_id
    )
    returning * into v_ev_status;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev_status) || jsonb_build_object('performed_by_name', v_actor_name));
  end if;

  if v_need_followup and p_followup_due_at is not null then
    insert into public.admission_lead_followups (
      institution_id, lead_id, follow_up_type, summary, status, due_at,
      created_by, updated_by, scope_id, client_request_id
    ) values (
      v_inst, p_lead_id, 'CALL',
      coalesce(nullif(btrim(coalesce(p_followup_summary, '')), ''), 'Callback for lead ' || p_lead_id::text),
      'OPEN', p_followup_due_at, v_uid, v_uid, v_scope,
      case when v_req_id is not null then v_req_id || ':followup' else null end
    )
    returning * into v_followup;

    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, followup_id, to_value, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'FOLLOW_UP_CREATED', v_followup.id,
      to_char(p_followup_due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      v_followup.summary, v_uid, v_req_id
    )
    returning * into v_ev_fu;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev_fu) || jsonb_build_object('performed_by_name', v_actor_name));

    select min(due_at) into v_next_fu_at
    from public.admission_lead_followups
    where institution_id = v_inst and lead_id = p_lead_id and status = 'OPEN' and due_at is not null;

    update public.admission_leads
    set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
    where id = p_lead_id and institution_id = v_inst;

    perform public.admissions_crm_write_required_audit(
      'FOLLOWUP_SCHEDULED', 'ADMISSION_LEAD_FOLLOWUP', v_followup.id, null,
      jsonb_build_object('lead_id', p_lead_id, 'follow_up_type', 'CALL', 'due_at', p_followup_due_at)
    );
  end if;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CALL_LOGGED', 'ADMISSION_LEAD_CALL', v_call.id, null,
    jsonb_build_object('lead_id', p_lead_id, 'outcome', p_outcome, 'duration_seconds', p_duration_seconds)
  );

  return jsonb_build_object(
    'call', to_jsonb(v_call),
    'staff_name', v_actor_name,
    'lead_status', v_next_status,
    'next_follow_up_at', v_next_fu_at,
    'created_followup', case when v_followup.id is not null then to_jsonb(v_followup) else null end,
    'crm_events', v_events,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_log_call(uuid, text, timestamptz, integer, text, boolean, timestamptz, text, text)
  from public, anon;
grant execute on function public.admissions_crm_log_call(uuid, text, timestamptz, integer, text, boolean, timestamptz, text, text)
  to authenticated;
