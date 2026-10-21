-- Restore must use the same mobile identity as intake.
-- The digits-only column keeps a 91 country prefix. mobile_canonical strips it.
-- Comparing the prefix form let restore succeed after intake had already
-- created an active lead for the same national number.

create or replace function public.data_protection_lead_restore_code(p_lead_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_before text;
begin
  select * into v_lead
  from public.admission_leads
  where id = p_lead_id;
  if not found then
    return 'NOT_FOUND';
  end if;

  if v_lead.deleted_at is null then
    return 'ALREADY_RESTORED';
  end if;

  select a.status_before into v_before
  from public.admission_deleted_leads a
  where a.lead_id = p_lead_id;

  if v_lead.status = 'CONVERTED'
     or v_lead.converted_application_id is not null
     or v_lead.converted_applicant_id is not null
     or v_before = 'CONVERTED' then
    return 'DEPENDENCY_CONFLICT';
  end if;

  if exists (
    select 1
    from public.admission_leads other
    where other.institution_id = v_lead.institution_id
      and other.id <> v_lead.id
      and other.deleted_at is null
      and (
        (
          nullif(v_lead.mobile_canonical, '') is not null
          and other.mobile_canonical = v_lead.mobile_canonical
        )
        or (
          v_lead.email_normalized is not null
          and other.email_normalized = v_lead.email_normalized
        )
        or (
          v_lead.external_provider is not null
          and v_lead.external_lead_id is not null
          and other.external_provider is not distinct from v_lead.external_provider
          and other.external_lead_id is not distinct from v_lead.external_lead_id
        )
      )
  ) then
    return 'DUPLICATE_CONFLICT';
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_lead_restore_code(uuid)
  from public, anon, authenticated;

comment on function public.data_protection_lead_restore_code(uuid) is
  'Restore eligibility. Mobile conflicts use mobile_canonical, the same identity as admissions intake. Email uses email_normalized. External id matches ignore archived rows via deleted_at is null.';

-- Serialize restores of equivalent mobiles. The previous lock hashed the
-- digits-only column, so a 91-prefix row and a national-number row did not
-- share a lock even though mobile_canonical treats them as one identity.
create or replace function public.restore_admission_deleted_lead(
  p_lead_id uuid,
  p_confirm_lead_number text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_archive public.admission_deleted_leads%rowtype;
  v_code text;
  v_next_status text;
  v_request_id text;
  v_actor_institution uuid;
  v_lock_key bigint;
  v_previous_owner uuid;
  v_restore_owner uuid;
  v_owner_cleared boolean := false;
  v_audit_message text;
begin
  select u.institution_id into v_actor_institution
  from public.users u
  where u.id = auth.uid();

  if p_request_id is not null and p_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_request_id := p_request_id;
  else
    v_request_id := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    if v_actor_institution is not null then
      perform public.data_protection_write_lead_audit(
        v_actor_institution,
        p_lead_id,
        'LEAD_RESTORE_REJECTED',
        'NOT_AUTHORIZED',
        v_request_id,
        'Canonical Global Super Admin is required.'
      );
    end if;
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'requestId', v_request_id
    );
  end if;

  if p_lead_id is null then
    perform public.data_protection_write_lead_audit(
      v_actor_institution,
      null,
      'LEAD_RESTORE_REJECTED',
      'NOT_FOUND',
      v_request_id,
      'Lead was not found.'
    );
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_request_id);
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
  for update;

  if not found then
    perform public.data_protection_write_lead_audit(
      v_actor_institution,
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'NOT_FOUND',
      v_request_id,
      'Lead was not found.'
    );
    return jsonb_build_object('code', 'NOT_FOUND', 'leadId', p_lead_id, 'requestId', v_request_id);
  end if;

  if exists (
    select 1
    from public.audit_logs al
    where al.request_id = v_request_id
      and al.entity_id = p_lead_id
      and al.action = 'LEAD_RESTORED'
  ) then
    return jsonb_build_object(
      'code', 'ALREADY_RESTORED',
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id,
      'idempotent', true
    );
  end if;

  if btrim(coalesce(p_confirm_lead_number, '')) is distinct from v_lead.lead_number then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      'RESTORE_FAILED',
      v_request_id,
      'Confirmation did not match the lead reference.'
    );
    return jsonb_build_object(
      'code', 'RESTORE_FAILED',
      'leadId', v_lead.id,
      'requestId', v_request_id,
      'message', 'Type the lead reference exactly to confirm restore.'
    );
  end if;

  v_lock_key := hashtext(
    v_lead.institution_id::text || ':m:' || coalesce(nullif(v_lead.mobile_canonical, ''), v_lead.id::text)
  )::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  v_code := public.data_protection_lead_restore_code(p_lead_id);
  if v_code is distinct from 'ELIGIBLE' then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      v_code,
      v_request_id,
      'Restore was not applied.'
    );
    return jsonb_build_object(
      'code', v_code,
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id
    );
  end if;

  select * into v_archive
  from public.admission_deleted_leads
  where lead_id = p_lead_id;

  v_next_status := v_lead.status;
  if v_archive.status_before in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED', 'NOT_INTERESTED', 'CLOSED') then
    v_next_status := v_archive.status_before;
  end if;

  v_previous_owner := coalesce(v_lead.assigned_to_user_id, v_archive.assigned_to_user_id);
  if public.data_protection_lead_owner_eligible(v_lead.institution_id, v_previous_owner) then
    v_restore_owner := v_previous_owner;
  else
    v_restore_owner := null;
    v_owner_cleared := v_previous_owner is not null;
  end if;

  perform set_config('issm.suppress_lead_domain_events', 'on', true);

  update public.admission_leads
  set
    deleted_at = null,
    deleted_by = null,
    deletion_reason = null,
    next_follow_up_at = null,
    assigned_to_user_id = v_restore_owner,
    status = v_next_status,
    updated_by = auth.uid()
  where id = p_lead_id
    and deleted_at is not null;

  if not found then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      'ALREADY_RESTORED',
      v_request_id,
      'Lead was already active.'
    );
    return jsonb_build_object(
      'code', 'ALREADY_RESTORED',
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id
    );
  end if;

  if v_owner_cleared then
    v_audit_message :=
      'Soft-deleted lead returned to the active CRM. Previous owner inactive or ineligible; restored unassigned.';
  else
    v_audit_message := 'Soft-deleted lead returned to the active CRM.';
  end if;

  perform public.data_protection_write_lead_audit(
    v_lead.institution_id,
    v_lead.id,
    'LEAD_RESTORED',
    'RESTORED',
    v_request_id,
    v_audit_message
  );

  return jsonb_build_object(
    'code', 'RESTORED',
    'leadId', v_lead.id,
    'leadNumber', v_lead.lead_number,
    'institutionId', v_lead.institution_id,
    'requestId', v_request_id,
    'idempotent', false,
    'assignedToUserId', v_restore_owner,
    'previousOwnerUserId', v_previous_owner,
    'ownerCleared', v_owner_cleared,
    'message', v_audit_message
  );
exception
  when unique_violation then
    perform public.data_protection_write_lead_audit(
      coalesce(v_lead.institution_id, v_actor_institution),
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'DUPLICATE_CONFLICT',
      v_request_id,
      'A uniqueness rule blocked restore.'
    );
    return jsonb_build_object(
      'code', 'DUPLICATE_CONFLICT',
      'leadId', p_lead_id,
      'requestId', v_request_id
    );
  when others then
    perform public.data_protection_write_lead_audit(
      coalesce(v_lead.institution_id, v_actor_institution),
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'RESTORE_FAILED',
      v_request_id,
      'Restore failed a database rule.'
    );
    return jsonb_build_object(
      'code', 'RESTORE_FAILED',
      'leadId', p_lead_id,
      'requestId', v_request_id,
      'message', 'The lead could not be restored.'
    );
end;
$$;

revoke all on function public.restore_admission_deleted_lead(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.restore_admission_deleted_lead(uuid, text, text) to authenticated;
