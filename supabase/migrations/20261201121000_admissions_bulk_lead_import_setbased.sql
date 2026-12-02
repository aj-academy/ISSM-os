-- Set-based CRM bulk lead import chunk processor (replaces per-row PostgREST intake).
-- service_role EXECUTE only. SECURITY DEFINER performs DML; RLS and triggers stay enabled.

-- ---------------------------------------------------------------------------
-- Bulk lead number allocator (ISSM-LEAD-YYYY-######)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_allocate_lead_numbers(
  p_institution_id uuid,
  p_count integer
)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'UTC'))::integer;
  v_end integer;
  v_start integer;
  v_i integer;
  v_numbers text[] := '{}';
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if coalesce(p_count, 0) <= 0 then
    return '{}';
  end if;

  insert into public.admission_lead_number_counters (institution_id, year_label, last_value)
  values (p_institution_id, v_year, 0)
  on conflict (institution_id, year_label) do nothing;

  update public.admission_lead_number_counters
  set last_value = last_value + p_count,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_end;

  if v_end is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate lead numbers';
  end if;

  v_start := v_end - p_count + 1;
  for v_i in v_start .. v_end loop
    v_numbers := array_append(
      v_numbers,
      format('ISSM-LEAD-%s-%s', v_year, lpad(v_i::text, 6, '0'))
    );
  end loop;

  return v_numbers;
end;
$$;

revoke all on function public.admissions_allocate_lead_numbers(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admissions_allocate_lead_numbers(uuid, integer)
  to service_role;

comment on function public.admissions_allocate_lead_numbers(uuid, integer) is
  'Allocates p_count sequential lead numbers for an institution in one counter bump. service_role EXECUTE only.';

-- ---------------------------------------------------------------------------
-- Default import assignment: leave new leads unassigned unless explicitly chosen
-- ---------------------------------------------------------------------------
alter table public.admission_lead_import_batches
  alter column assignment_strategy set default 'UNASSIGNED';

-- ---------------------------------------------------------------------------
-- Process one chunk of VALID import rows set-based
-- ---------------------------------------------------------------------------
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
  v_num_idx integer := 0;
  v_now timestamptz := now();
  v_row record;
  v_resolve record;
  v_assigned uuid;
  v_event_type text;
  v_reason text;
  v_dup_lead uuid;
  v_source_id uuid;
  v_attr_id uuid;
  v_has_primary boolean;
  v_assignment_mode text;
begin
  if p_batch_id is null or p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: batch and institution are required';
  end if;

  select *
    into v_batch
  from public.admission_lead_import_batches b
  where b.id = p_batch_id
    and b.institution_id = p_institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: import batch not found';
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

  v_uploaded_by := v_batch.uploaded_by;
  v_confirmed_by := v_batch.confirmed_by;
  v_source_filename := v_batch.source_filename;

  -- Multi-chunk callers may reuse one transaction; drop any leftover temp table first.
  drop table if exists tmp_import_chunk;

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
    outcome text
  ) on commit drop;

  -- external_lead_id is NOT NULL: populate on INSERT (never leave null for a later UPDATE).
  insert into tmp_import_chunk (row_id, row_number, normalized, external_lead_id)
  select
    r.id,
    r.row_number,
    coalesce(r.normalized_payload, '{}'::jsonb),
    format('import:%s:%s', p_batch_id, r.row_number)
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
    enquiry_summary = nullif(btrim(coalesce(t.normalized ->> 'enquirySummary', '')), ''),
    external_lead_id = format('import:%s:%s', p_batch_id, t.row_number);

  update tmp_import_chunk t
  set
    mobile_canonical = public.admissions_canonical_mobile(t.mobile),
    email_normalized = nullif(lower(btrim(coalesce(t.email, ''))), '');

  update tmp_import_chunk t
  set validation_error = 'Row is missing required fields.'
  where t.first_name is null
    or t.mobile is null
    or length(coalesce(t.mobile_canonical, '')) < 10
    or length(coalesce(t.mobile_canonical, '')) > 15;

  -- Within-chunk duplicate keys (defensive; preview usually flags these)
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

  -- CRM duplicates: external idempotency key
  update tmp_import_chunk t
  set
    dup_lead_id = l.id,
    dup_reason = 'DUPLICATE_EXTERNAL_LEAD_ID'
  from public.admission_leads l
  where t.validation_error is null
    and t.within_file_dup = false
    and l.institution_id = p_institution_id
    and l.external_provider = 'MANUAL_IMPORT'
    and l.external_lead_id = t.external_lead_id
    and l.deleted_at is null;

  -- Ambiguous mobile vs email (two different existing leads) — before single-key dup flags
  update tmp_import_chunk t
  set
    validation_error = 'AMBIGUOUS_MOBILE_EMAIL_CONFLICT',
    dup_lead_id = null,
    dup_reason = null
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and t.email_normalized is not null
    and exists (
      select 1
      from public.admission_leads m
      where m.institution_id = p_institution_id
        and m.mobile_canonical = t.mobile_canonical
        and m.deleted_at is null
        and m.status not in ('CLOSED', 'NOT_INTERESTED')
    )
    and exists (
      select 1
      from public.admission_leads e
      where e.institution_id = p_institution_id
        and e.email_normalized = t.email_normalized
        and e.deleted_at is null
        and e.status not in ('CLOSED', 'NOT_INTERESTED')
    )
    and not exists (
      select 1
      from public.admission_leads l
      where l.institution_id = p_institution_id
        and l.mobile_canonical = t.mobile_canonical
        and l.email_normalized = t.email_normalized
        and l.deleted_at is null
        and l.status not in ('CLOSED', 'NOT_INTERESTED')
    )
    and (
      select m.id
      from public.admission_leads m
      where m.institution_id = p_institution_id
        and m.mobile_canonical = t.mobile_canonical
        and m.deleted_at is null
        and m.status not in ('CLOSED', 'NOT_INTERESTED')
      order by m.created_at asc
      limit 1
    ) <> (
      select e.id
      from public.admission_leads e
      where e.institution_id = p_institution_id
        and e.email_normalized = t.email_normalized
        and e.deleted_at is null
        and e.status not in ('CLOSED', 'NOT_INTERESTED')
      order by e.created_at asc
      limit 1
    );

  -- CRM duplicates: open mobile
  update tmp_import_chunk t
  set
    dup_lead_id = l.id,
    dup_reason = coalesce(t.dup_reason, 'DUPLICATE_MOBILE')
  from public.admission_leads l
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and l.institution_id = p_institution_id
    and l.mobile_canonical = t.mobile_canonical
    and l.deleted_at is null
    and l.status not in ('CLOSED', 'NOT_INTERESTED');

  -- CRM duplicates: open email (when no mobile match yet)
  update tmp_import_chunk t
  set
    dup_lead_id = l.id,
    dup_reason = coalesce(t.dup_reason, 'DUPLICATE_EMAIL')
  from public.admission_leads l
  where t.validation_error is null
    and t.within_file_dup = false
    and t.dup_lead_id is null
    and t.email_normalized is not null
    and l.institution_id = p_institution_id
    and l.email_normalized = t.email_normalized
    and l.deleted_at is null
    and l.status not in ('CLOSED', 'NOT_INTERESTED');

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
  where true;

  select count(*)::integer into v_new_count
  from tmp_import_chunk t
  where t.is_new;

  if v_new_count > 0 then
    v_numbers := public.admissions_allocate_lead_numbers(p_institution_id, v_new_count);
    if coalesce(array_length(v_numbers, 1), 0) <> v_new_count then
      raise exception 'ADMISSIONS_VALIDATION: lead number allocation mismatch';
    end if;

    v_num_idx := 0;
    for v_row in
      select *
      from tmp_import_chunk t
      where t.is_new
      order by t.row_number
    loop
      v_num_idx := v_num_idx + 1;
      update tmp_import_chunk t
      set
        new_lead_id = gen_random_uuid(),
        lead_number = v_numbers[v_num_idx]
      where t.row_id = v_row.row_id;
    end loop;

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
      status,
      enquiry_summary,
      external_provider,
      external_lead_id,
      external_form_or_campaign,
      intake_received_at,
      created_by,
      updated_by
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
      'NEW',
      t.enquiry_summary,
      'MANUAL_IMPORT',
      t.external_lead_id,
      v_source_filename,
      v_now,
      v_uploaded_by,
      v_uploaded_by
    from tmp_import_chunk t
    where t.is_new
      and t.new_lead_id is not null
      and t.lead_number is not null;
  end if;

  -- Assignment for newly created leads (UNASSIGNED keeps null; others mirror intake resolution)
  for v_row in
    select *
    from tmp_import_chunk t
    where t.is_new
      and t.new_lead_id is not null
    order by t.row_number
  loop
    v_assigned := null;
    v_event_type := null;
    v_reason := null;
    v_assignment_mode := 'MANUAL';

    if v_strategy = 'UNASSIGNED' then
      v_assigned := null;
    else
      select *
        into v_resolve
      from public.admissions_resolve_intake_assignee(
        p_institution_id,
        v_row.programme_id,
        v_row.offering_id,
        case
          when v_strategy = 'FIXED_STAFF' then v_fixed_assignee
          when v_strategy = 'COUNSELLOR_COLUMN' then v_row.counsellor_user_id
          else null
        end
      )
      limit 1;

      if v_resolve.assignee_user_id is not null then
        v_event_type := case
          when coalesce(v_resolve.from_preferred, false) then 'LEAD_ASSIGNED'
          else 'ASSIGNMENT_ENGINE_APPLIED'
        end;
        if public.admissions_intake_assign_lead_once(
          p_institution_id,
          v_row.new_lead_id,
          v_resolve.assignee_user_id,
          coalesce(v_resolve.mode, 'MANUAL'),
          v_event_type,
          format('Assigned from MANUAL_IMPORT batch %s.', v_source_filename)
        ) then
          v_assigned := v_resolve.assignee_user_id;
          v_assignment_mode := coalesce(v_resolve.mode, 'MANUAL');
        else
          select l.assigned_to_user_id into v_assigned
          from public.admission_leads l
          where l.id = v_row.new_lead_id;
        end if;
      end if;
    end if;

    update tmp_import_chunk t
    set
      assigned_to_user_id = v_assigned,
      assignment_mode = coalesce(v_assignment_mode, 'MANUAL'),
      outcome = 'ACCEPTED'
    where t.row_id = v_row.row_id;
  end loop;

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

  -- Source attributions (IMPORT origin) for accepted + CRM duplicate rows
  for v_row in
    select *
    from tmp_import_chunk t
    where t.outcome in ('ACCEPTED', 'DUPLICATE')
      and coalesce(t.dup_lead_id, t.new_lead_id) is not null
    order by t.row_number
  loop
    v_dup_lead := coalesce(v_row.new_lead_id, v_row.dup_lead_id);
    v_source_id := null;
    v_attr_id := null;

    if v_row.source is not null and length(btrim(v_row.source)) > 0 then
      select s.id into v_source_id
      from public.admission_lead_sources s
      where s.institution_id = p_institution_id
        and lower(btrim(s.code)) = lower(btrim(v_row.source))
      order by s.is_active desc, s.created_at
      limit 1;
    end if;

    if v_source_id is not null then
      select a.id into v_attr_id
      from public.admission_lead_source_attributions a
      where a.institution_id = p_institution_id
        and a.lead_id = v_dup_lead
        and a.source_id = v_source_id
      limit 1;

      if v_attr_id is null then
        select exists (
          select 1
          from public.admission_lead_source_attributions a
          where a.lead_id = v_dup_lead
            and a.is_primary = true
        ) into v_has_primary;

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
        values (
          p_institution_id,
          v_dup_lead,
          v_source_id,
          'IMPORT',
          not coalesce(v_has_primary, false),
          v_now,
          v_now,
          p_batch_id,
          v_source_filename
        )
        on conflict (lead_id, source_id) do update
        set
          last_seen_at = excluded.last_seen_at,
          import_batch_id = excluded.import_batch_id,
          form_or_campaign = excluded.form_or_campaign,
          updated_at = now()
        returning id into v_attr_id;
      else
        update public.admission_lead_source_attributions a
        set
          last_seen_at = v_now,
          import_batch_id = p_batch_id,
          form_or_campaign = v_source_filename,
          updated_at = now()
        where a.id = v_attr_id;
      end if;

      if v_row.outcome = 'DUPLICATE' then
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
        values (
          p_institution_id,
          'AUTO_MATCHED',
          case when v_row.within_file_dup then 'WITHIN_FILE' else 'IMPORT' end,
          coalesce(v_row.dup_reason, v_row.validation_error, 'Existing lead matched during import.'),
          v_row.first_name,
          v_row.last_name,
          v_row.mobile,
          v_row.email,
          v_row.source,
          v_source_id,
          v_source_filename,
          p_batch_id,
          v_row.row_id,
          v_dup_lead,
          v_attr_id,
          v_now
        );
      end if;
    end if;
  end loop;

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
exception
  when others then
  raise;
end;
$$;

revoke all on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer)
  to service_role;

comment on function public.admissions_bulk_import_process_valid_chunk(uuid, uuid, integer) is
  'Processes up to p_limit VALID import rows in one transaction: duplicates, set-based inserts, attributions, LEAD_IMPORTED events. service_role EXECUTE only.';