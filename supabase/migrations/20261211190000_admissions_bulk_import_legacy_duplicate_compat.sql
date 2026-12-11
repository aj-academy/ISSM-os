-- Follow-up: REAL import duplicate matching includes legacy NULL-scope institutional leads.
-- Does not modify 20261211170000 or 20261211180000 (already installed in QA).
-- This migration only replaces admissions_bulk_import_process_valid_chunk.
--
-- Compatibility:
--   * REAL batch scope: match same REAL scope_id OR legacy institutional scope_id IS NULL.
--   * TEST batch scope: match exact TEST scope_id only (never NULL / REAL / other TEST).
--   * Continues to require non-null batch.scope_id (no invented REAL default).
--   * Does not backfill, reclassify, or rewrite historical leads.
--
-- Does not weaken RLS. service_role EXECUTE only.

create or replace function public.admissions_bulk_import_process_valid_chunk(
  p_batch_id uuid,
  p_institution_id uuid,
  p_limit integer default 2000
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.admission_lead_import_batches%rowtype;
  v_strategy text;
  v_fixed_assignee uuid;
  v_verified_fixed_assignee uuid;
  v_uploaded_by uuid;
  v_confirmed_by uuid;
  v_source_filename text;
  v_limit integer := least(greatest(coalesce(p_limit, 2000), 1), 5000);
  v_new_count integer := 0;
  v_accepted integer := 0;
  v_duplicates integer := 0;
  v_failed integer := 0;
  v_processed integer := 0;
  v_remaining integer := 0;
  v_numbers text[];
  v_chunk_mobiles text[];
  v_chunk_emails text[];
  v_chunk_external_ids text[];
  v_batch_scope uuid;
  v_batch_scope_kind text;
  v_now timestamptz := now();
begin
  if p_batch_id is null or p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: batch and institution are required';
  end if;

  -- Serialize import chunks per institution so concurrent batches cannot both
  -- accept the same open mobile/email (batch-only locks leave a race).
  perform pg_advisory_xact_lock(
    hashtextextended('admissions-bulk-import:' || p_institution_id::text, 0)
  );
  perform pg_advisory_xact_lock(hashtextextended(p_batch_id::text, 0));

  select *
    into v_batch
  from public.admission_lead_import_batches b
  where b.id = p_batch_id
    and b.institution_id = p_institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: import batch not found';
  end if;

  -- Inherit batch operational scope for all created leads/related rows.
  -- Do not invent a default REAL scope when the batch is unclassified.
  v_batch_scope := v_batch.scope_id;
  if v_batch_scope is null then
    raise exception 'ADMISSIONS_VALIDATION: import batch is missing operational scope';
  end if;
  select s.kind
    into v_batch_scope_kind
  from public.data_scopes s
  where s.id = v_batch_scope
    and s.institution_id = p_institution_id;
  if v_batch_scope_kind is null or v_batch_scope_kind not in ('REAL', 'TEST') then
    raise exception 'ADMISSIONS_VALIDATION: import batch scope is invalid for institution';
  end if;

  v_strategy := coalesce(
    nullif(btrim(v_batch.assignment_strategy), ''),
    nullif(btrim(v_batch.column_mapping #>> '{__importAssignment,assignmentStrategy}'), ''),
    'UNASSIGNED'
  );
  if v_strategy not in ('UNASSIGNED', 'FIXED_STAFF', 'COUNSELLOR_COLUMN') then
    v_strategy := 'UNASSIGNED';
  end if;

  v_fixed_assignee := v_batch.fixed_assignee_user_id;
  if v_fixed_assignee is null then
    v_fixed_assignee := nullif(
      btrim(v_batch.column_mapping #>> '{__importAssignment,fixedAssigneeUserId}'),
      ''
    )::uuid;
  end if;

  if v_strategy = 'FIXED_STAFF' and v_fixed_assignee is not null then
    select m.user_id
      into v_verified_fixed_assignee
    from public.admissions_staff_memberships m
    join public.users u on u.id = m.user_id
    where m.institution_id = p_institution_id
      and m.user_id = v_fixed_assignee
      and m.status = 'ACTIVE'
      and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
      and u.status = 'ACTIVE'
    limit 1;
  end if;

  v_uploaded_by := v_batch.uploaded_by;
  v_confirmed_by := v_batch.confirmed_by;
  v_source_filename := v_batch.source_filename;

  -- Multi-chunk callers may reuse one transaction; drop any leftover temp table first.
  drop table if exists pg_temp.tmp_import_chunk;
  drop table if exists pg_temp.tmp_open_leads_by_mobile;
  drop table if exists pg_temp.tmp_open_leads_by_email;
  drop table if exists pg_temp.tmp_open_leads_by_external;

  create temp table tmp_import_chunk (
    row_id uuid primary key,
    row_number integer not null,
    normalized jsonb not null,
    first_name text,
    middle_name text,
    last_name text,
    mobile text,
    mobile_canonical text,
    email text,
    email_normalized text,
    source text,
    programme_id uuid,
    offering_id uuid,
    counsellor_user_id uuid,
    enquiry_summary text,
    external_lead_id text not null,
    validation_error text,
    dup_lead_id uuid,
    dup_reason text,
    within_file_dup boolean not null default false,
    is_new boolean not null default false,
    new_lead_id uuid,
    lead_number text,
    assigned_to_user_id uuid,
    assignment_mode text,
    outcome text,
    row_scope_id uuid,
    source_id uuid
  ) on commit drop;

  insert into tmp_import_chunk (row_id, row_number, normalized, external_lead_id, row_scope_id)
  select
    r.id,
    r.row_number,
    coalesce(r.normalized_payload, '{}'::jsonb),
    format('import:%s:%s', p_batch_id, r.row_number),
    r.scope_id
  from public.admission_lead_import_rows r
  where r.batch_id = p_batch_id
    and r.institution_id = p_institution_id
    and r.status = 'VALID'
  order by r.row_number
  limit v_limit;

  get diagnostics v_processed = row_count;
  if v_processed = 0 then
    select count(*)::integer into v_remaining
    from public.admission_lead_import_rows r
    where r.batch_id = p_batch_id
      and r.institution_id = p_institution_id
      and r.status = 'VALID';
    return jsonb_build_object(
      'processed', 0,
      'accepted', 0,
      'duplicates', 0,
      'failed', 0,
      'remaining', v_remaining
    );
  end if;

  update tmp_import_chunk t
  set
    first_name = nullif(btrim(coalesce(t.normalized ->> 'firstName', '')), ''),
    middle_name = nullif(btrim(coalesce(t.normalized ->> 'middleName', '')), ''),
    last_name = coalesce(nullif(btrim(coalesce(t.normalized ->> 'lastName', '')), ''), '-'),
    mobile = nullif(btrim(coalesce(t.normalized ->> 'mobile', '')), ''),
    email = nullif(btrim(coalesce(t.normalized ->> 'email', '')), ''),
    source = coalesce(
      nullif(btrim(coalesce(t.normalized ->> 'source', '')), ''),
      nullif(btrim(coalesce(v_batch.fixed_source, '')), ''),
      'MANUAL_IMPORT'
    ),
    programme_id = nullif(btrim(coalesce(t.normalized ->> 'programmeId', '')), '')::uuid,
    offering_id = nullif(btrim(coalesce(t.normalized ->> 'admissionProgramOfferingId', '')), '')::uuid,
    counsellor_user_id = nullif(btrim(coalesce(t.normalized ->> 'counsellorUserId', '')), '')::uuid,
    enquiry_summary = nullif(btrim(coalesce(t.normalized ->> 'enquirySummary', '')), '')
  where t.row_id is not null;

  update tmp_import_chunk t
  set
    mobile_canonical = public.admissions_canonical_mobile(t.mobile),
    email_normalized = nullif(lower(btrim(coalesce(t.email, ''))), '')
  where t.row_id is not null;

  update tmp_import_chunk t
  set validation_error = 'Row is missing required fields.'
  where t.first_name is null
    or t.mobile is null
    or length(coalesce(t.mobile_canonical, '')) < 10
    or length(coalesce(t.mobile_canonical, '')) > 15;

  update tmp_import_chunk t
  set validation_error = 'ROW_SCOPE_MISMATCH'
  where t.validation_error is null
    and t.row_scope_id is not null
    and t.row_scope_id is distinct from v_batch_scope;

  update tmp_import_chunk t
  set source_id = s.id
  from public.admission_lead_sources s
  where t.validation_error is null
    and t.source is not null
    and s.institution_id = p_institution_id
    and lower(btrim(s.code)) = lower(btrim(t.source));

  with ranked as (
    select
      t.row_id,
      row_number() over (
        partition by t.mobile_canonical
        order by t.row_number
      ) as mobile_rank,
      case
        when t.email_normalized is not null then
          row_number() over (
            partition by t.email_normalized
            order by t.row_number
          )
        else 1
      end as email_rank
    from tmp_import_chunk t
    where t.validation_error is null
      and t.mobile_canonical is not null
  )
  update tmp_import_chunk t
  set
    within_file_dup = true,
    dup_reason = 'WITHIN_CHUNK_DUPLICATE',
    validation_error = 'Duplicate mobile within import chunk.'
  from ranked r
  where t.row_id = r.row_id
    and t.validation_error is null
    and (r.mobile_rank > 1 or (t.email_normalized is not null and r.email_rank > 1));

  -- Key-scoped duplicate lookups: probe existing partial indexes ONLY for keys
  -- present in this chunk instead of scanning and sorting every institution lead.
  select
    coalesce(array_agg(distinct t.mobile_canonical) filter (where t.mobile_canonical is not null), '{}'::text[]),
    coalesce(array_agg(distinct t.email_normalized) filter (where t.email_normalized is not null), '{}'::text[]),
    coalesce(array_agg(distinct t.external_lead_id) filter (where t.external_lead_id is not null), '{}'::text[])
    into v_chunk_mobiles, v_chunk_emails, v_chunk_external_ids
  from tmp_import_chunk t
  where t.validation_error is null
    and t.within_file_dup = false;

  -- Duplicate eligibility:
  --   same batch scope always; REAL batches also include legacy NULL-scope leads.
  -- TEST batches never match NULL / REAL / other TEST scopes.
  create temp table tmp_open_leads_by_mobile on commit drop as
  select distinct on (l.mobile_canonical)
    l.id,
    l.mobile_canonical,
    l.email_normalized
  from public.admission_leads l
  where cardinality(v_chunk_mobiles) > 0
    and l.institution_id = p_institution_id
    and (
      l.scope_id = v_batch_scope
      or (v_batch_scope_kind = 'REAL' and l.scope_id is null)
    )
    and l.deleted_at is null
    and l.status not in ('CLOSED', 'NOT_INTERESTED')
    and l.mobile_canonical = any(v_chunk_mobiles)
  order by l.mobile_canonical, l.created_at asc;

  create index tmp_open_leads_by_mobile_idx on tmp_open_leads_by_mobile (mobile_canonical);

  create temp table tmp_open_leads_by_email on commit drop as
  select distinct on (l.email_normalized)
    l.id,
    l.email_normalized,
    l.mobile_canonical
  from public.admission_leads l
  where cardinality(v_chunk_emails) > 0
    and l.institution_id = p_institution_id
    and (
      l.scope_id = v_batch_scope
      or (v_batch_scope_kind = 'REAL' and l.scope_id is null)
    )
    and l.deleted_at is null
    and l.status not in ('CLOSED', 'NOT_INTERESTED')
    and l.email_normalized = any(v_chunk_emails)
  order by l.email_normalized, l.created_at asc;

  create index tmp_open_leads_by_email_idx on tmp_open_leads_by_email (email_normalized);

  create temp table tmp_open_leads_by_external on commit drop as
  select l.id, l.external_lead_id
  from public.admission_leads l
  where cardinality(v_chunk_external_ids) > 0
    and l.institution_id = p_institution_id
    and (
      l.scope_id = v_batch_scope
      or (v_batch_scope_kind = 'REAL' and l.scope_id is null)
    )
    and l.external_provider = 'MANUAL_IMPORT'
    and l.deleted_at is null
    and l.external_lead_id = any(v_chunk_external_ids);

  create index tmp_open_leads_by_external_idx on tmp_open_leads_by_external (external_lead_id);

  update tmp_import_chunk t
  set
    dup_lead_id = x.id,
    dup_reason = 'DUPLICATE_EXTERNAL_LEAD_ID'
  from tmp_open_leads_by_external x
  where t.validation_error is null
    and t.within_file_dup = false
    and x.external_lead_id = t.external_lead_id;

  update tmp_import_chunk t
  set
    validation_error = 'AMBIGUOUS_MOBILE_EMAIL_CONFLICT',
    dup_lead_id = null,
    dup_reason = null
  from tmp_open_leads_by_mobile m,
       tmp_open_leads_by_email e
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and t.email_normalized is not null
    and m.mobile_canonical = t.mobile_canonical
    and e.email_normalized = t.email_normalized
    and m.id <> e.id
    and (
      m.email_normalized is distinct from t.email_normalized
      or e.mobile_canonical is distinct from t.mobile_canonical
    );

  update tmp_import_chunk t
  set
    dup_lead_id = m.id,
    dup_reason = coalesce(t.dup_reason, 'DUPLICATE_MOBILE')
  from tmp_open_leads_by_mobile m
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and m.mobile_canonical = t.mobile_canonical;

  update tmp_import_chunk t
  set
    dup_lead_id = e.id,
    dup_reason = coalesce(t.dup_reason, 'DUPLICATE_EMAIL')
  from tmp_open_leads_by_email e
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and t.email_normalized is not null
    and e.email_normalized = t.email_normalized;

  update tmp_import_chunk t
  set
    outcome = case
      when t.validation_error is not null and t.dup_lead_id is null then 'FAILED'
      when t.dup_lead_id is not null or t.within_file_dup then 'DUPLICATE'
      else 'NEW'
    end,
    is_new = (
      t.validation_error is null
      and t.dup_lead_id is null
      and t.within_file_dup = false
    )
  where t.row_id is not null;

  select count(*)::integer into v_new_count
  from tmp_import_chunk t
  where t.is_new;

  if v_new_count > 0 then
    v_numbers := public.admissions_allocate_lead_numbers(p_institution_id, v_new_count);
    if coalesce(array_length(v_numbers, 1), 0) <> v_new_count then
      raise exception 'ADMISSIONS_VALIDATION: lead number allocation mismatch';
    end if;

    with ordered as (
      select
        t.row_id,
        row_number() over (order by t.row_number) as ord
      from tmp_import_chunk t
      where t.is_new
    )
    update tmp_import_chunk t
    set
      new_lead_id = gen_random_uuid(),
      lead_number = v_numbers[o.ord]
    from ordered o
    where t.row_id = o.row_id;

    -- Resolve assignment BEFORE inserting into admission_leads so assigned_to_user_id
    -- is written in a single INSERT without a second full-chunk UPDATE on admission_leads.
    if v_strategy = 'FIXED_STAFF' then
      update tmp_import_chunk t
      set
        assigned_to_user_id = v_verified_fixed_assignee,
        assignment_mode = 'MANUAL',
        outcome = 'ACCEPTED'
      where t.is_new
        and t.new_lead_id is not null;
    elsif v_strategy = 'COUNSELLOR_COLUMN' then
      update tmp_import_chunk t
      set
        assigned_to_user_id = m.user_id,
        assignment_mode = 'MANUAL',
        outcome = 'ACCEPTED'
      from public.admissions_staff_memberships m
      join public.users u on u.id = m.user_id
      where t.is_new
        and t.new_lead_id is not null
        and t.counsellor_user_id is not null
        and m.institution_id = p_institution_id
        and m.user_id = t.counsellor_user_id
        and m.status = 'ACTIVE'
        and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
        and u.status = 'ACTIVE';

      update tmp_import_chunk t
      set
        assigned_to_user_id = null,
        assignment_mode = 'MANUAL',
        outcome = 'ACCEPTED'
      where t.is_new
        and t.new_lead_id is not null
        and t.outcome is distinct from 'ACCEPTED';
    else
      update tmp_import_chunk t
      set
        assigned_to_user_id = null,
        assignment_mode = 'MANUAL',
        outcome = 'ACCEPTED'
      where t.is_new
        and t.new_lead_id is not null;
    end if;

    insert into public.admission_leads (
      id,
      institution_id,
      lead_number,
      first_name,
      middle_name,
      last_name,
      email,
      mobile,
      programme_id,
      admission_program_offering_id,
      source,
      primary_source_id,
      status,
      assigned_to_user_id,
      enquiry_summary,
      external_provider,
      external_lead_id,
      external_form_or_campaign,
      intake_received_at,
      created_by,
      updated_by,
      scope_id
    )
    select
      t.new_lead_id,
      p_institution_id,
      t.lead_number,
      t.first_name,
      t.middle_name,
      t.last_name,
      t.email_normalized,
      t.mobile_canonical,
      t.programme_id,
      t.offering_id,
      coalesce(nullif(btrim(t.source), ''), 'OTHER'),
      t.source_id,
      'NEW',
      t.assigned_to_user_id,
      t.enquiry_summary,
      'MANUAL_IMPORT',
      t.external_lead_id,
      v_source_filename,
      v_now,
      v_uploaded_by,
      v_uploaded_by,
      v_batch_scope
    from tmp_import_chunk t
    where t.is_new
      and t.new_lead_id is not null
      and t.lead_number is not null;
  end if;

  insert into public.admission_lead_assignment_events (
    institution_id,
    lead_id,
    event_type,
    previous_owner_user_id,
    new_owner_user_id,
    assignment_mode,
    reason,
    import_batch_id,
    performed_by,
    performed_at
  )
  select
    p_institution_id,
    t.new_lead_id,
    'LEAD_IMPORTED',
    null,
    t.assigned_to_user_id,
    coalesce(t.assignment_mode, 'MANUAL'),
    format('Imported from batch %s.', v_source_filename),
    p_batch_id,
    v_confirmed_by,
    v_now
  from tmp_import_chunk t
  where t.outcome = 'ACCEPTED'
    and t.new_lead_id is not null;

  if to_regclass('public.admission_lead_crm_events') is not null then
    insert into public.admission_lead_crm_events (
      institution_id,
      lead_id,
      event_type,
      remarks,
      performed_at
    )
    select
      p_institution_id,
      t.new_lead_id,
      'LEAD_IMPORTED',
      left(format('Imported from batch %s.', v_source_filename), 500),
      v_now
    from tmp_import_chunk t
    where t.outcome = 'ACCEPTED'
      and t.new_lead_id is not null;
  end if;

  insert into public.admission_lead_source_attributions (
    institution_id,
    lead_id,
    source_id,
    origin,
    is_primary,
    first_seen_at,
    last_seen_at,
    import_batch_id,
    form_or_campaign
  )
  select
    p_institution_id,
    coalesce(t.new_lead_id, t.dup_lead_id),
    s.id,
    'IMPORT',
    t.outcome = 'ACCEPTED',
    v_now,
    v_now,
    p_batch_id,
    v_source_filename
  from tmp_import_chunk t
  join public.admission_lead_sources s
    on s.institution_id = p_institution_id
    and (
      (t.source_id is not null and s.id = t.source_id)
      or (
        t.source_id is null
        and t.source is not null
        and lower(btrim(s.code)) = lower(btrim(t.source))
      )
    )
  where t.outcome in ('ACCEPTED', 'DUPLICATE')
    and coalesce(t.new_lead_id, t.dup_lead_id) is not null
    and t.source is not null
    and length(btrim(t.source)) > 0
  on conflict (lead_id, source_id) do update
  set
    last_seen_at = excluded.last_seen_at,
    import_batch_id = excluded.import_batch_id,
    form_or_campaign = excluded.form_or_campaign,
    updated_at = now();

  insert into public.admission_lead_duplicate_submissions (
    institution_id,
    status,
    duplicate_type,
    match_reason,
    incoming_first_name,
    incoming_last_name,
    incoming_mobile,
    incoming_email,
    source_code,
    source_id,
    vendor_label,
    import_batch_id,
    import_row_id,
    existing_lead_id,
    attribution_id,
    received_at
  )
  select
    p_institution_id,
    'AUTO_MATCHED',
    case when t.within_file_dup then 'WITHIN_FILE' else 'IMPORT' end,
    coalesce(t.dup_reason, t.validation_error, 'Existing lead matched during import.'),
    t.first_name,
    t.last_name,
    t.mobile,
    t.email,
    t.source,
    s.id,
    v_source_filename,
    p_batch_id,
    t.row_id,
    coalesce(t.new_lead_id, t.dup_lead_id),
    a.id,
    v_now
  from tmp_import_chunk t
  join public.admission_lead_sources s
    on s.institution_id = p_institution_id
    and (
      (t.source_id is not null and s.id = t.source_id)
      or (
        t.source_id is null
        and t.source is not null
        and lower(btrim(s.code)) = lower(btrim(t.source))
      )
    )
  left join public.admission_lead_source_attributions a
    on a.institution_id = p_institution_id
    and a.lead_id = coalesce(t.new_lead_id, t.dup_lead_id)
    and a.source_id = s.id
  where t.outcome = 'DUPLICATE'
    and coalesce(t.new_lead_id, t.dup_lead_id) is not null
    and t.source is not null
    and length(btrim(t.source)) > 0;

  insert into public.admission_integration_intake_events (
    institution_id,
    provider,
    external_lead_id,
    idempotency_key,
    result,
    lead_id,
    existing_lead_id,
    form_or_campaign,
    source,
    assignment_mode,
    assigned_to_user_id,
    received_at,
    processed_at,
    scope_id
  )
  select
    p_institution_id,
    'MANUAL_IMPORT',
    t.external_lead_id,
    t.external_lead_id,
    'CREATED',
    t.new_lead_id,
    null,
    v_source_filename,
    t.source,
    coalesce(t.assignment_mode, 'MANUAL'),
    t.assigned_to_user_id,
    v_now,
    v_now,
    v_batch_scope
  from tmp_import_chunk t
  where t.outcome = 'ACCEPTED'
    and t.new_lead_id is not null
  on conflict (institution_id, provider, idempotency_key) do nothing;

  insert into public.admission_integration_intake_events (
    institution_id,
    provider,
    external_lead_id,
    idempotency_key,
    result,
    lead_id,
    existing_lead_id,
    form_or_campaign,
    source,
    received_at,
    processed_at,
    scope_id
  )
  select
    p_institution_id,
    'MANUAL_IMPORT',
    t.external_lead_id,
    t.external_lead_id,
    'DUPLICATE',
    null,
    t.dup_lead_id,
    v_source_filename,
    t.source,
    v_now,
    v_now,
    v_batch_scope
  from tmp_import_chunk t
  where t.outcome = 'DUPLICATE'
    and t.dup_lead_id is not null
  on conflict (institution_id, provider, idempotency_key) do nothing;

  -- Within-chunk duplicates have no existing CRM lead yet; point them at the
  -- kept new lead so finalizeBatch counts them as duplicates (WITH_LEAD), not failures.
  update tmp_import_chunk t
  set dup_lead_id = keep.new_lead_id
  from tmp_import_chunk keep
  where t.within_file_dup
    and t.outcome = 'DUPLICATE'
    and t.dup_lead_id is null
    and keep.new_lead_id is not null
    and keep.row_number < t.row_number
    and (
      keep.mobile_canonical = t.mobile_canonical
      or (
        t.email_normalized is not null
        and keep.email_normalized = t.email_normalized
      )
    );

  update public.admission_lead_import_rows r
  set
    status = 'ACCEPTED',
    created_lead_id = t.new_lead_id,
    assigned_to_user_id = t.assigned_to_user_id,
    validation_reason = null
  from tmp_import_chunk t
  where r.id = t.row_id
    and r.institution_id = p_institution_id
    and r.status = 'VALID'
    and t.outcome = 'ACCEPTED';

  update public.admission_lead_import_rows r
  set
    status = 'SKIPPED',
    created_lead_id = t.dup_lead_id,
    validation_reason = coalesce(t.dup_reason, t.validation_error)
  from tmp_import_chunk t
  where r.id = t.row_id
    and r.institution_id = p_institution_id
    and r.status = 'VALID'
    and t.outcome = 'DUPLICATE';

  update public.admission_lead_import_rows r
  set
    status = 'SKIPPED',
    created_lead_id = null,
    validation_reason = left(coalesce(t.validation_error, 'Import failed for this row.'), 500)
  from tmp_import_chunk t
  where r.id = t.row_id
    and r.institution_id = p_institution_id
    and r.status = 'VALID'
    and t.outcome = 'FAILED';

  select
    count(*) filter (where t.outcome = 'ACCEPTED')::integer,
    count(*) filter (where t.outcome = 'DUPLICATE')::integer,
    count(*) filter (where t.outcome = 'FAILED')::integer
  into v_accepted, v_duplicates, v_failed
  from tmp_import_chunk t;

  select count(*)::integer into v_remaining
  from public.admission_lead_import_rows r
  where r.batch_id = p_batch_id
    and r.institution_id = p_institution_id
    and r.status = 'VALID';

  return jsonb_build_object(
    'processed', v_processed,
    'accepted', v_accepted,
    'duplicates', v_duplicates,
    'failed', v_failed,
    'remaining', v_remaining
  );
end;
$$;

revoke all on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer)
  to service_role;

comment on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer) is
  'Bulk import chunk processor with parent-batch operational scope inheritance. REAL batches match same-scope and legacy NULL-scope open leads; TEST batches stay exact-scope isolated. Catalogue primary_source_id stamping. service_role EXECUTE only.';
