-- Data Protection Phase 5B — Retention & deletion governance integration.
-- Depends on Phase 5A (20261019180000). Does NOT enable Gate A/B.
-- Does NOT physically delete. Does NOT authorize purge.
-- Review-only until explicitly applied. No production apply in this PR.

-- ---------------------------------------------------------------------------
-- Soft governance status (no confidential hold reasons)
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_soft_governance_status(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_has_policy boolean := false;
  v_hold boolean := false;
begin
  if p_institution_id is null or p_record_category is null or p_record_id is null then
    return 'REVIEW_REQUIRED';
  end if;

  if to_regclass('public.data_protection_legal_holds') is null
     or to_regclass('public.data_protection_retention_policies') is null then
    return 'REVIEW_REQUIRED';
  end if;

  v_hold := public.data_protection_record_has_active_legal_hold(
    p_institution_id, p_record_category, p_record_id
  );
  if v_hold then
    return 'LEGAL_HOLD_ACTIVE';
  end if;

  if p_record_category = 'STUDENT_RECORD' then
    return 'DELETION_BLOCKED';
  end if;

  select exists (
    select 1
    from public.data_protection_retention_policies p
    where p.institution_id = p_institution_id
      and p.record_category = p_record_category
      and p.policy_status = 'ACTIVE'
  ) into v_has_policy;

  if not v_has_policy then
    return 'REVIEW_REQUIRED';
  end if;

  return 'RETENTION_ACTIVE';
end;
$$;

revoke all on function public.data_protection_soft_governance_status(uuid, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Structured retention summary for deletion-request preview (GSA-visible detail)
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_build_deletion_retention_summary(
  p_institution_id uuid,
  p_lead_id uuid,
  p_deletion_request_status text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_policy public.data_protection_retention_policies%rowtype;
  v_hold_count integer := 0;
  v_anchor timestamptz;
  v_expires_at timestamptz;
  v_soft text;
  v_reasons text[] := array[]::text[];
  v_eligibility_result text := 'REVIEW_REQUIRED';
  v_note text;
begin
  if to_regclass('public.data_protection_retention_policies') is null then
    return jsonb_build_object(
      'available', false,
      'failClosed', true,
      'recordCategory', 'ADMISSIONS_LEAD',
      'eligibilityStatus', 'REVIEW_REQUIRED',
      'softStatus', 'REVIEW_REQUIRED',
      'retentionNote', 'Retention governance is unavailable until Phase 5A SQL is applied. Fail closed: no purge.',
      'activeHold', false,
      'activeHoldCount', 0,
      'physicalPurgeAuthorized', false
    );
  end if;

  v_soft := public.data_protection_soft_governance_status(
    p_institution_id, 'ADMISSIONS_LEAD', p_lead_id
  );

  select count(*)::int into v_hold_count
  from public.data_protection_legal_holds h
  where h.institution_id = p_institution_id
    and h.status = 'ACTIVE'
    and (
      h.scope_type = 'INSTITUTION'
      or (h.scope_type = 'RECORD_CATEGORY' and h.record_category = 'ADMISSIONS_LEAD')
      or (
        h.scope_type = 'RECORD_IDS'
        and h.record_category = 'ADMISSIONS_LEAD'
        and exists (
          select 1 from public.data_protection_legal_hold_targets t
          where t.hold_id = h.id and t.record_id = p_lead_id
        )
      )
    );

  select * into v_policy
  from public.data_protection_retention_policies p
  where p.institution_id = p_institution_id
    and p.record_category = 'ADMISSIONS_LEAD'
    and p.policy_status = 'ACTIVE'
  limit 1;

  select coalesce(l.deleted_at, l.created_at)
  into v_anchor
  from public.admission_leads l
  where l.id = p_lead_id
    and l.institution_id = p_institution_id;

  if v_hold_count > 0 then
    v_eligibility_result := 'BLOCKED';
    v_reasons := array_append(v_reasons, format('Active legal hold(s) protect this record (%s).', v_hold_count));
  end if;

  if v_anchor is null then
    if v_eligibility_result <> 'BLOCKED' then
      v_eligibility_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(v_reasons, 'Lead was not found in institution scope.');
  end if;

  if v_policy.id is null then
    if v_eligibility_result <> 'BLOCKED' then
      v_eligibility_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(v_reasons, 'No active retention policy is configured for ADMISSIONS_LEAD.');
  elsif v_anchor is not null then
    v_expires_at := v_anchor + make_interval(days => v_policy.retention_duration_days);
    if v_expires_at > now() then
      v_eligibility_result := 'BLOCKED';
      v_reasons := array_append(
        v_reasons,
        format('Retention period has not expired (expires %s).', v_expires_at::text)
      );
    end if;

    if v_policy.requires_approval
       and coalesce(p_deletion_request_status, '') is distinct from 'APPROVED' then
      if v_eligibility_result <> 'BLOCKED' then
        v_eligibility_result := 'REVIEW_REQUIRED';
      end if;
      v_reasons := array_append(
        v_reasons,
        'Active policy requires an approved deletion request before eligibility.'
      );
    end if;
  end if;

  v_reasons := array_append(v_reasons, 'Physical purge is not available. Approval never authorizes permanent deletion.');

  if v_eligibility_result = 'ELIGIBLE' then
    v_eligibility_result := 'REVIEW_REQUIRED';
    v_reasons := array_append(v_reasons, 'Governance review required: no physical deletion authorization.');
  end if;

  v_note := format(
    'Category ADMISSIONS_LEAD · status %s · soft %s · policy %s · holds %s · purge never authorized.',
    v_eligibility_result,
    v_soft,
    case when v_policy.id is null then 'NONE' else format('v%s ACTIVE', v_policy.policy_version) end,
    v_hold_count
  );

  return jsonb_build_object(
    'available', true,
    'failClosed', false,
    'recordCategory', 'ADMISSIONS_LEAD',
    'eligibilityStatus', v_eligibility_result,
    'softStatus', v_soft,
    'policyId', v_policy.id,
    'policyVersion', v_policy.policy_version,
    'policyStatus', v_policy.policy_status,
    'retentionDurationDays', v_policy.retention_duration_days,
    'retentionStartEvent', v_policy.retention_start_event,
    'retentionExpiresAt', v_expires_at,
    'requiresApproval', coalesce(v_policy.requires_approval, true),
    'deletionRequestStatus', p_deletion_request_status,
    'activeHold', v_hold_count > 0,
    'activeHoldCount', v_hold_count,
    'blockingReasons', to_jsonb(v_reasons),
    'retentionNote', v_note,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.data_protection_build_deletion_retention_summary(uuid, uuid, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rewrite preview to include live retention governance (fail closed)
-- ---------------------------------------------------------------------------
create or replace function public.preview_data_protection_deletion_request(
  p_request_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_deletion_requests%rowtype;
  v_lead public.admission_leads%rowtype;
  v_archive public.admission_deleted_leads%rowtype;
  v_institution_name text;
  v_requester_name text;
  v_reviewer_name text;
  v_eligibility text;
  v_decision_eligible boolean := false;
  v_warnings jsonb;
  v_audit jsonb := '[]'::jsonb;
  v_apps integer := 0;
  v_followups integer := 0;
  v_calls integer := 0;
  v_retention jsonb;
  v_retention_note text;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_request_id is null then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select * into v_row
  from public.data_protection_deletion_requests
  where id = p_request_id;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if not public.data_protection_can_view_deletion_request(
    v_row.requester_user_id,
    v_row.institution_id
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  select * into v_lead from public.admission_leads where id = v_row.target_lead_id;
  select * into v_archive from public.admission_deleted_leads where lead_id = v_row.target_lead_id;
  select i.name into v_institution_name from public.institutions i where i.id = v_row.institution_id;
  select u.full_name into v_requester_name from public.users u where u.id = v_row.requester_user_id;
  if v_row.reviewer_user_id is not null then
    select u.full_name into v_reviewer_name from public.users u where u.id = v_row.reviewer_user_id;
  end if;

  v_eligibility := public.data_protection_deletion_request_eligibility(v_row.target_lead_id);
  v_warnings := public.data_protection_deletion_request_dependency_warnings(v_row.target_lead_id);

  begin
    v_retention := public.data_protection_build_deletion_retention_summary(
      v_row.institution_id,
      v_row.target_lead_id,
      v_row.status
    );
  exception when others then
    v_retention := jsonb_build_object(
      'available', false,
      'failClosed', true,
      'recordCategory', 'ADMISSIONS_LEAD',
      'eligibilityStatus', 'REVIEW_REQUIRED',
      'softStatus', 'REVIEW_REQUIRED',
      'retentionNote', 'Retention governance evaluation failed. Fail closed: no purge.',
      'activeHold', false,
      'activeHoldCount', 0,
      'blockingReasons', jsonb_build_array('Retention evaluation unavailable.'),
      'physicalPurgeAuthorized', false
    );
  end;

  v_retention_note := coalesce(v_retention ->> 'retentionNote', 'Retention governance unavailable. Fail closed.');

  -- Institution staff receive soft status only — never hold counts, reasons, or policy internals.
  if not public.is_canonical_global_super_admin() then
    v_retention := jsonb_build_object(
      'available', coalesce((v_retention ->> 'available')::boolean, false),
      'failClosed', coalesce((v_retention ->> 'failClosed')::boolean, true),
      'recordCategory', 'ADMISSIONS_LEAD',
      'eligibilityStatus', coalesce(v_retention ->> 'eligibilityStatus', 'REVIEW_REQUIRED'),
      'softStatus', coalesce(v_retention ->> 'softStatus', 'REVIEW_REQUIRED'),
      'policyId', null,
      'policyVersion', null,
      'policyStatus', null,
      'retentionDurationDays', null,
      'retentionStartEvent', null,
      'retentionExpiresAt', null,
      'requiresApproval', true,
      'deletionRequestStatus', v_row.status,
      'activeHold', false,
      'activeHoldCount', 0,
      'blockingReasons', '[]'::jsonb,
      'retentionNote', format(
        'Governance status: %s. Physical purge is not available.',
        coalesce(v_retention ->> 'softStatus', 'REVIEW_REQUIRED')
      ),
      'physicalPurgeAuthorized', false
    );
    v_retention_note := v_retention ->> 'retentionNote';
  end if;

  if v_row.status = 'PENDING'
     and v_eligibility = 'ELIGIBLE'
     and public.is_canonical_global_super_admin()
     and v_row.requester_user_id is distinct from auth.uid() then
    v_decision_eligible := true;
  end if;

  -- Active legal hold / blocked retention never allows decision eligibility.
  if coalesce(v_retention ->> 'activeHold', 'false') = 'true'
     or coalesce(v_retention ->> 'eligibilityStatus', '') = 'BLOCKED'
     or v_eligibility in ('LEGAL_HOLD_ACTIVE', 'RETENTION_BLOCKED') then
    v_decision_eligible := false;
  end if;

  if v_row.status = 'PENDING' and v_eligibility = 'LEAD_RESTORED' then
    v_warnings := jsonb_build_array(
      'This lead has been restored and is no longer eligible for approval.'
    ) || v_warnings;
  end if;

  if v_eligibility = 'LEGAL_HOLD_ACTIVE' then
    v_warnings := jsonb_build_array(
      'An active legal hold blocks approval of this deletion request.'
    ) || v_warnings;
  end if;

  if v_eligibility = 'RETENTION_BLOCKED' then
    v_warnings := jsonb_build_array(
      'Retention policy blocks approval until the retention period expires.'
    ) || v_warnings;
  end if;

  select count(*) into v_followups
  from public.admission_lead_followups f where f.lead_id = v_row.target_lead_id;
  select count(*) into v_calls
  from public.admission_lead_calls c where c.lead_id = v_row.target_lead_id;
  if v_lead.converted_application_id is not null then
    v_apps := 1;
  end if;

  select coalesce(jsonb_agg(row_to_json(h)::jsonb), '[]'::jsonb)
  into v_audit
  from (
    select
      al.created_at as at,
      al.action,
      al.after_json ->> 'result' as result,
      al.actor_role as role,
      al.reason,
      al.request_id as "requestId"
    from public.audit_logs al
    where al.entity_type = 'DATA_PROTECTION_DELETION_REQUEST'
      and al.entity_id = v_row.id
      and al.action in (
        'DELETION_REQUEST_CREATED',
        'DELETION_REQUEST_APPROVED',
        'DELETION_REQUEST_REJECTED',
        'DELETION_REQUEST_CANCELLED'
      )
    order by al.created_at desc
    limit 30
  ) h;

  return jsonb_build_object(
    'code', 'OK',
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'recordType', v_row.record_type,
    'status', v_row.status,
    'leadId', v_row.target_lead_id,
    'leadNumber', coalesce(v_archive.lead_number, v_lead.lead_number),
    'displayName', coalesce(v_archive.display_name, btrim(v_lead.first_name || ' ' || v_lead.last_name)),
    'institutionId', v_row.institution_id,
    'institutionName', v_institution_name,
    'requesterUserId', v_row.requester_user_id,
    'requesterName', v_requester_name,
    'requestedAt', v_row.requested_at,
    'requestReason', v_row.request_reason,
    'reviewerUserId', v_row.reviewer_user_id,
    'reviewerName', v_reviewer_name,
    'reviewedAt', v_row.reviewed_at,
    'decisionReason', v_row.decision_reason,
    'cancelledAt', v_row.cancelled_at,
    'softDeleted', v_lead.deleted_at is not null,
    'deletedAt', coalesce(v_lead.deleted_at, v_archive.deleted_at),
    'source', coalesce(v_lead.source, v_archive.source),
    'eligibility', v_eligibility,
    'decisionEligible', v_decision_eligible,
    'canCancel', (
      v_row.status = 'PENDING'
      and v_row.requester_user_id = auth.uid()
      and public.is_admissions_leads_writer()
    ),
    'canApprove', v_decision_eligible,
    'canReject', (
      v_row.status = 'PENDING'
      and public.is_canonical_global_super_admin()
      and v_row.requester_user_id is distinct from auth.uid()
    ),
    'retentionNote', v_retention_note,
    'retentionGovernance', v_retention,
    'purgeAuthorized', false,
    'dependencies', jsonb_build_object(
      'applications', v_apps,
      'convertedApplicant', v_lead.converted_applicant_id is not null,
      'followups', v_followups,
      'calls', v_calls
    ),
    'warnings', v_warnings,
    'expectedOutcome', case
      when v_row.status = 'APPROVED' then
        'Administrative review was approved. The lead remains soft-deleted. No permanent deletion occurred.'
      when v_row.status = 'REJECTED' then
        'Administrative review was rejected. The lead remains soft-deleted.'
      when v_row.status = 'CANCELLED' then
        'The requester cancelled this review. The lead remains soft-deleted.'
      when v_eligibility = 'LEAD_RESTORED' then
        'The lead is active again. This pending request cannot be approved.'
      when v_eligibility = 'LEGAL_HOLD_ACTIVE' then
        'An active legal hold blocks approval. The lead remains soft-deleted. No permanent deletion occurred.'
      else
        'Approval records a governance decision only. It does not permanently delete the record.'
    end,
    'audit', v_audit
  );
end;
$$;

revoke all on function public.preview_data_protection_deletion_request(uuid)
  from public, anon, authenticated;
grant execute on function public.preview_data_protection_deletion_request(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Staff/GSA soft indicator RPC (no hold reasons)
-- ---------------------------------------------------------------------------
create or replace function public.get_data_protection_record_governance_indicator(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_can_view boolean := false;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_institution_id is null or p_record_category is null or p_record_id is null then
    return jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'institution, category, and record id are required');
  end if;

  if public.is_canonical_global_super_admin() then
    v_can_view := true;
  elsif public.is_admissions_leads_writer()
        and exists (
          select 1 from public.admission_leads l
          where l.id = p_record_id and l.institution_id = p_institution_id
        )
        and exists (
          select 1 from public.users u
          where u.id = auth.uid() and u.institution_id = p_institution_id
        ) then
    v_can_view := true;
  end if;

  if not v_can_view then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  begin
    v_status := public.data_protection_soft_governance_status(
      p_institution_id, p_record_category, p_record_id
    );
  exception when others then
    v_status := 'REVIEW_REQUIRED';
  end;

  return jsonb_build_object(
    'code', 'OK',
    'institutionId', p_institution_id,
    'recordCategory', p_record_category,
    'recordId', p_record_id,
    'softStatus', v_status,
    'label', case v_status
      when 'LEGAL_HOLD_ACTIVE' then 'LEGAL HOLD ACTIVE'
      when 'RETENTION_ACTIVE' then 'RETENTION ACTIVE'
      when 'DELETION_BLOCKED' then 'DELETION BLOCKED'
      else 'REVIEW REQUIRED'
    end,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.get_data_protection_record_governance_indicator(uuid, text, uuid)
  from public, anon;
grant execute on function public.get_data_protection_record_governance_indicator(uuid, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Governance reporting (GSA only, institution-scoped aggregates)
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_governance_report(
  p_institution_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_policies jsonb := '[]'::jsonb;
  v_coverage jsonb := '[]'::jsonb;
  v_holds jsonb := '[]'::jsonb;
  v_pending_reviews jsonb := '[]'::jsonb;
  v_blocked_requests jsonb := '[]'::jsonb;
  v_expiring jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  if to_regclass('public.data_protection_retention_policies') is null then
    return jsonb_build_object(
      'code', 'UNAVAILABLE',
      'message', 'Retention governance tables are not installed.',
      'physicalPurgeAuthorized', false
    );
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_policies
  from (
    select
      p.id,
      p.institution_id,
      i.name as institution_name,
      p.record_category,
      p.policy_status,
      p.policy_version,
      p.retention_duration_days,
      p.requires_approval,
      p.effective_from,
      p.is_active
    from public.data_protection_retention_policies p
    join public.institutions i on i.id = p.institution_id
    where (p_institution_id is null or p.institution_id = p_institution_id)
    order by i.name, p.record_category, p.policy_version desc
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_coverage
  from (
    select
      i.id as institution_id,
      i.name as institution_name,
      cat.record_category,
      exists (
        select 1
        from public.data_protection_retention_policies p
        where p.institution_id = i.id
          and p.record_category = cat.record_category
          and p.policy_status = 'ACTIVE'
      ) as has_active_policy
    from public.institutions i
    cross join (
      values
        ('ADMISSIONS_LEAD'),
        ('ADMISSIONS_APPLICATION'),
        ('ADMISSIONS_DOCUMENT'),
        ('STUDENT_RECORD'),
        ('ACADEMIC_RECORD'),
        ('PLACEMENT_RECORD'),
        ('DELETION_REQUEST')
    ) as cat(record_category)
    where coalesce(i.status, 'ACTIVE') = 'ACTIVE'
      and (p_institution_id is null or i.id = p_institution_id)
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_holds
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.status,
      h.scope_type,
      h.record_category,
      h.review_at,
      h.start_at,
      h.title
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status = 'ACTIVE'
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.created_at desc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_pending_reviews
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.review_at,
      h.title,
      h.status
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status in ('PENDING_APPROVAL', 'ACTIVE')
      and h.review_at is not null
      and h.review_at <= (current_date + 30)
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.review_at asc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_blocked_requests
  from (
    select
      r.id,
      r.request_reference,
      r.institution_id,
      i.name as institution_name,
      r.status,
      r.target_lead_id,
      public.data_protection_deletion_request_eligibility(r.target_lead_id) as eligibility
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    where r.status = 'PENDING'
      and (p_institution_id is null or r.institution_id = p_institution_id)
      and public.data_protection_deletion_request_eligibility(r.target_lead_id) in (
        'LEGAL_HOLD_ACTIVE', 'ARCHIVE_MISSING', 'LEAD_RESTORED', 'NOT_FOUND'
      )
    order by r.requested_at desc
    limit 200
  ) x;

  -- Expiring retention: soft-deleted leads whose verified retention window ends within 30 days.
  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_expiring
  from (
    select
      l.id as lead_id,
      l.institution_id,
      i.name as institution_name,
      p.retention_duration_days,
      (coalesce(l.deleted_at, l.created_at) + make_interval(days => p.retention_duration_days)) as retention_expires_at
    from public.admission_leads l
    join public.institutions i on i.id = l.institution_id
    join public.data_protection_retention_policies p
      on p.institution_id = l.institution_id
     and p.record_category = 'ADMISSIONS_LEAD'
     and p.policy_status = 'ACTIVE'
    where l.deleted_at is not null
      and (p_institution_id is null or l.institution_id = p_institution_id)
      and (coalesce(l.deleted_at, l.created_at) + make_interval(days => p.retention_duration_days))
          between now() and (now() + interval '30 days')
      and not public.data_protection_record_has_active_legal_hold(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      )
    order by retention_expires_at asc
    limit 200
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'policies', v_policies,
    'coverage', v_coverage,
    'activeHolds', v_holds,
    'pendingHoldReviews', v_pending_reviews,
    'blockedDeletionRequests', v_blocked_requests,
    'expiringRetention', v_expiring,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.list_data_protection_governance_report(uuid)
  from public, anon;
grant execute on function public.list_data_protection_governance_report(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Separation of duties: legal hold approve / reject / release
-- ---------------------------------------------------------------------------
create or replace function public.approve_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_APPROVAL' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_APPROVAL holds can be approved';
  end if;
  if v_row.requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot approve their own legal hold';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'ACTIVE',
      approved_by_user_id = v_actor,
      decision_reason = btrim(p_decision_reason),
      start_at = coalesce(start_at, now()),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_APPROVED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.approve_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.approve_data_protection_legal_hold(uuid, text)
  to authenticated;

create or replace function public.reject_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_APPROVAL' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_APPROVAL holds can be rejected';
  end if;
  if v_row.requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot reject their own legal hold';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'REJECTED',
      rejected_by_user_id = v_actor,
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_REJECTED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.reject_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.reject_data_protection_legal_hold(uuid, text)
  to authenticated;

create or replace function public.release_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only ACTIVE holds can be released';
  end if;
  -- Release remains canonical-GSA only (enforced above) with full audit.
  -- Dual-control release beyond GSA gate is reserved for Phase 5C.

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'RELEASED',
      released_by_user_id = v_actor,
      released_at = now(),
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_RELEASED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.release_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.release_data_protection_legal_hold(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Policy activation: separation of duties when requires_approval
-- ---------------------------------------------------------------------------
create or replace function public.activate_data_protection_retention_policy(
  p_policy_id uuid,
  p_change_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_retention_policies%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_change_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: change reason must be at least 10 characters';
  end if;

  select * into v_row
  from public.data_protection_retention_policies
  where id = p_policy_id
  for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: retention policy not found';
  end if;
  if v_row.policy_status not in ('DRAFT', 'INACTIVE') then
    raise exception 'DATA_PROTECTION_CONFLICT: only DRAFT or INACTIVE policies can be activated';
  end if;
  if v_row.requires_approval and v_row.created_by = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: policy creator cannot activate a policy that requires approval';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_row.institution_id::text || ':' || v_row.record_category, 0)
  );

  v_before := to_jsonb(v_row);

  update public.data_protection_retention_policies
  set policy_status = 'SUPERSEDED',
      is_active = false,
      updated_by = v_actor,
      updated_at = now()
  where institution_id = v_row.institution_id
    and record_category = v_row.record_category
    and policy_status = 'ACTIVE'
    and id <> v_row.id;

  update public.data_protection_retention_policies
  set policy_status = 'ACTIVE',
      is_active = true,
      policy_version = v_row.policy_version + case when v_row.policy_status = 'INACTIVE' then 1 else 0 end,
      updated_by = v_actor,
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.data_protection_retention_policy_versions (
    policy_id, institution_id, record_category, policy_version, snapshot, changed_by, change_reason
  ) values (
    v_row.id, v_row.institution_id, v_row.record_category, v_row.policy_version, to_jsonb(v_row), v_actor, p_change_reason
  )
  on conflict (policy_id, policy_version) do nothing;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'RETENTION_POLICY_ACTIVATED', 'DATA_PROTECTION_RETENTION_POLICY', v_row.id,
    v_before, to_jsonb(v_row), p_change_reason
  );

  return jsonb_build_object('code', 'OK', 'policy', to_jsonb(v_row));
end;
$$;

revoke all on function public.activate_data_protection_retention_policy(uuid, text)
  from public, anon;
grant execute on function public.activate_data_protection_retention_policy(uuid, text)
  to authenticated;

comment on function public.list_data_protection_governance_report(uuid) is
  'Phase 5B GSA governance aggregates. Never deletes. Never authorizes purge.';
comment on function public.get_data_protection_record_governance_indicator(uuid, text, uuid) is
  'Phase 5B soft status indicator. No confidential hold reasons.';

-- ---------------------------------------------------------------------------
-- Align approve + batch approve with retention/hold blocks (single source of truth).
-- Extends deletion-request eligibility used by approve RPCs — not preview-only.
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_deletion_request_eligibility(
  p_lead_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_policy public.data_protection_retention_policies%rowtype;
  v_anchor timestamptz;
  v_expires_at timestamptz;
begin
  if p_lead_id is null then
    return 'NOT_FOUND';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id;

  if not found then
    return 'NOT_FOUND';
  end if;

  if v_lead.deleted_at is null then
    return 'LEAD_RESTORED';
  end if;

  if not exists (
    select 1
    from public.admission_deleted_leads a
    where a.lead_id = p_lead_id
  ) then
    return 'ARCHIVE_MISSING';
  end if;

  if to_regclass('public.data_protection_legal_holds') is not null
     and public.data_protection_record_has_active_legal_hold(
       v_lead.institution_id,
       'ADMISSIONS_LEAD',
       p_lead_id
     ) then
    return 'LEGAL_HOLD_ACTIVE';
  end if;

  -- Retention unexpired blocks approval (same gate preview uses for BLOCKED).
  if to_regclass('public.data_protection_retention_policies') is not null then
    select * into v_policy
    from public.data_protection_retention_policies p
    where p.institution_id = v_lead.institution_id
      and p.record_category = 'ADMISSIONS_LEAD'
      and p.policy_status = 'ACTIVE'
    limit 1;

    if found then
      v_anchor := coalesce(v_lead.deleted_at, v_lead.created_at);
      if v_anchor is not null then
        v_expires_at := v_anchor + make_interval(days => v_policy.retention_duration_days);
        if v_expires_at > now() then
          return 'RETENTION_BLOCKED';
        end if;
      end if;
    end if;
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_deletion_request_eligibility(uuid)
  from public, anon, authenticated;
