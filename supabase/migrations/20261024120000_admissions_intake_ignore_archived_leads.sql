-- P0: Soft-deleted (archived) leads must not block intake or appear as
-- "existing" matches that staff cannot open in Lead Management.
--
-- Root cause: admissions_intake_resolve_and_create_lead matched mobile/email
-- on rows with deleted_at set. Manual create then returned EXISTING_LEAD with
-- an id that list/detail queries exclude via deleted_at IS NULL — success toast
-- with an invisible lead.

drop index if exists public.admission_leads_open_mobile_canonical_idx;

create index admission_leads_open_mobile_canonical_idx
  on public.admission_leads (institution_id, mobile_canonical)
  where status not in ('CLOSED', 'NOT_INTERESTED')
    and deleted_at is null;

-- External provider idempotency must not block re-intake after archive.
drop index if exists public.admission_leads_inst_external_uidx;

create unique index admission_leads_inst_external_uidx
  on public.admission_leads (institution_id, external_provider, external_lead_id)
  where external_provider is not null
    and external_lead_id is not null
    and deleted_at is null;

create or replace function public.admissions_intake_resolve_and_create_lead(
  p_institution_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_programme_id uuid,
  p_admission_program_offering_id uuid,
  p_source text,
  p_enquiry_summary text,
  p_external_provider text,
  p_external_lead_id text,
  p_external_form_or_campaign text,
  p_intake_received_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile_canon text := public.admissions_canonical_mobile(p_mobile);
  v_email_norm text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_mobile_lock bigint;
  v_email_lock bigint;
  v_by_mobile uuid;
  v_by_email uuid;
  v_by_external uuid;
  v_row public.admission_leads%rowtype;
  v_number text;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if btrim(coalesce(p_first_name, '')) = '' or btrim(coalesce(p_last_name, '')) = '' then
    raise exception 'ADMISSIONS_VALIDATION: name is required';
  end if;
  if length(v_mobile_canon) < 10 or length(v_mobile_canon) > 15 then
    raise exception 'ADMISSIONS_VALIDATION: mobile is invalid';
  end if;

  -- Transaction-scoped advisory locks serialize concurrent intakes for same keys.
  v_mobile_lock := hashtextextended(p_institution_id::text || ':m:' || v_mobile_canon, 0);
  perform pg_advisory_xact_lock(v_mobile_lock);
  if v_email_norm is not null then
    v_email_lock := hashtextextended(p_institution_id::text || ':e:' || v_email_norm, 0);
    perform pg_advisory_xact_lock(v_email_lock);
  end if;

  if p_external_provider is not null
     and btrim(p_external_provider) <> ''
     and p_external_lead_id is not null
     and btrim(p_external_lead_id) <> '' then
    select id into v_by_external
    from public.admission_leads
    where institution_id = p_institution_id
      and external_provider = p_external_provider
      and external_lead_id = p_external_lead_id
      and deleted_at is null
    limit 1;
    if v_by_external is not null then
      return jsonb_build_object(
        'outcome', 'DUPLICATE',
        'reason', 'DUPLICATE_EXTERNAL_LEAD_ID',
        'existing_lead_id', v_by_external,
        'lead', null
      );
    end if;
  end if;

  select id into v_by_mobile
  from public.admission_leads
  where institution_id = p_institution_id
    and mobile_canonical = v_mobile_canon
    and deleted_at is null
    and status not in ('CLOSED', 'NOT_INTERESTED')
  order by created_at asc
  limit 1;

  if v_email_norm is not null then
    select id into v_by_email
    from public.admission_leads
    where institution_id = p_institution_id
      and email_normalized = v_email_norm
      and deleted_at is null
      and status not in ('CLOSED', 'NOT_INTERESTED')
    order by created_at asc
    limit 1;
  end if;

  if v_by_mobile is not null and v_by_email is not null and v_by_mobile <> v_by_email then
    return jsonb_build_object(
      'outcome', 'AMBIGUOUS_DUPLICATE',
      'reason', 'AMBIGUOUS_MOBILE_EMAIL_CONFLICT',
      'existing_lead_id', v_by_mobile,
      'email_match_lead_id', v_by_email,
      'lead', null
    );
  end if;

  if v_by_mobile is not null then
    return jsonb_build_object(
      'outcome', 'DUPLICATE',
      'reason', 'DUPLICATE_MOBILE',
      'existing_lead_id', v_by_mobile,
      'lead', null
    );
  end if;

  if v_by_email is not null then
    return jsonb_build_object(
      'outcome', 'DUPLICATE',
      'reason', 'DUPLICATE_EMAIL',
      'existing_lead_id', v_by_email,
      'lead', null
    );
  end if;

  v_number := public.admissions_next_lead_number(p_institution_id);

  insert into public.admission_leads (
    institution_id, lead_number,
    first_name, middle_name, last_name,
    email, mobile,
    programme_id, admission_program_offering_id,
    source, status, enquiry_summary,
    external_provider, external_lead_id, external_form_or_campaign, intake_received_at,
    created_by, updated_by
  ) values (
    p_institution_id, v_number,
    btrim(p_first_name), nullif(btrim(coalesce(p_middle_name, '')), ''), btrim(p_last_name),
    v_email_norm, v_mobile_canon,
    p_programme_id, p_admission_program_offering_id,
    coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'OTHER'),
    'NEW',
    nullif(btrim(coalesce(p_enquiry_summary, '')), ''),
    nullif(btrim(coalesce(p_external_provider, '')), ''),
    nullif(btrim(coalesce(p_external_lead_id, '')), ''),
    nullif(btrim(coalesce(p_external_form_or_campaign, '')), ''),
    coalesce(p_intake_received_at, now()),
    null, null
  )
  returning * into v_row;

  return jsonb_build_object(
    'outcome', 'CREATED',
    'reason', null,
    'existing_lead_id', null,
    'lead', to_jsonb(v_row)
  );
exception
  when unique_violation then
    if p_external_provider is not null and p_external_lead_id is not null then
      select id into v_by_external
      from public.admission_leads
      where institution_id = p_institution_id
        and external_provider = p_external_provider
        and external_lead_id = p_external_lead_id
        and deleted_at is null
      limit 1;
      if v_by_external is not null then
        return jsonb_build_object(
          'outcome', 'DUPLICATE',
          'reason', 'DUPLICATE_EXTERNAL_LEAD_ID',
          'existing_lead_id', v_by_external,
          'lead', null
        );
      end if;
    end if;
    raise;
end;
$$;

revoke all on function public.admissions_intake_resolve_and_create_lead(
  uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz
) from public, anon, authenticated;

comment on function public.admissions_intake_resolve_and_create_lead(
  uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz
) is
  'Canonical intake create/resolve. Duplicate mobile/email/external matches ignore soft-deleted (archived) leads so staff can create a fresh active lead after archive.';
