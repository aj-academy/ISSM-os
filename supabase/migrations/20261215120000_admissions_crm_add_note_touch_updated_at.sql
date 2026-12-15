-- Additive: bump admission_leads.updated_at when a note is saved so Lead Desk
-- "Updated" and activity-range filters stay aligned with Journey activity.
-- Also scopes idempotent NOTE_ADDED replay to the requested lead_id so a reused
-- client_request_id cannot return another lead's note within the same institution.
-- Does not change note storage (admission_lead_crm_events NOTE_ADDED).

create or replace function public.admissions_crm_add_note(
  p_lead_id uuid,
  p_note text,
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
  v_ev public.admission_lead_crm_events%rowtype;
  v_fu public.admission_lead_followups%rowtype;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_text text := btrim(coalesce(p_note, ''));
  v_summary text;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if length(v_text) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: note text is required';
  end if;
  v_summary := case when v_text like 'Note:%' then v_text else 'Note: ' || v_text end;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_req_id is not null then
    select * into v_ev
    from public.admission_lead_crm_events
    where institution_id = v_inst
      and lead_id = p_lead_id
      and client_request_id = v_req_id
      and event_type = 'NOTE_ADDED'
    limit 1;
    if found then
      if v_ev.followup_id is not null then
        select * into v_fu
        from public.admission_lead_followups
        where id = v_ev.followup_id
          and institution_id = v_inst
          and lead_id = p_lead_id
        limit 1;
      end if;
      return jsonb_build_object(
        'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
        'followup', case when v_fu.id is not null then to_jsonb(v_fu) else null end,
        'staff_name', v_actor_name,
        'idempotent_replay', true
      );
    end if;

    -- Same institution request id already used on a different lead: refuse reuse.
    if exists (
      select 1
      from public.admission_lead_crm_events
      where institution_id = v_inst
        and client_request_id = v_req_id
        and event_type = 'NOTE_ADDED'
        and lead_id <> p_lead_id
      limit 1
    ) then
      raise exception 'ADMISSIONS_CONFLICT: client_request_id already used for another lead'
        using errcode = '23505';
    end if;
  end if;

  if v_lead.status not in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    insert into public.admission_lead_followups (
      institution_id, lead_id, follow_up_type, summary, occurred_at,
      created_by, status, due_at, completed_at, completed_by, updated_by, scope_id, client_request_id
    ) values (
      v_inst, p_lead_id, 'OTHER', v_summary, now(),
      v_uid, 'COMPLETED', now(), now(), v_uid, v_uid, v_scope, v_req_id
    )
    returning * into v_fu;
  end if;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, 'NOTE_ADDED', v_fu.id, v_summary, v_uid, v_req_id
  )
  returning * into v_ev;

  update public.admission_leads
  set updated_at = now(), updated_by = v_uid
  where id = p_lead_id and institution_id = v_inst and deleted_at is null;

  perform public.admissions_crm_write_required_audit(
    'LEAD_NOTE_ADDED', 'ADMISSION_LEAD', p_lead_id, null,
    jsonb_build_object('crm_event_id', v_ev.id, 'followup_id', v_fu.id)
  );

  return jsonb_build_object(
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
    'followup', case when v_fu.id is not null then to_jsonb(v_fu) else null end,
    'staff_name', v_actor_name,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_add_note(uuid, text, text) from public, anon;
grant execute on function public.admissions_crm_add_note(uuid, text, text) to authenticated;
