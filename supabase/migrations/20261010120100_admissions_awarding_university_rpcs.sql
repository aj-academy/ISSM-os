-- ISSM College OS
-- Awarding University: RPC updates for application create, offers, confirmation, handover.

-- ---------------------------------------------------------------------------
-- create_admission_application — optional university (auto when single mapped)
-- ---------------------------------------------------------------------------
drop function if exists public.create_admission_application(uuid, uuid);

create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_applications%rowtype;
  v_number text;
  v_univ_id uuid := p_awarding_university_id;
  v_mapped_count integer;
  v_only_univ uuid;
begin
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null or p_applicant_id is null or p_admission_program_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  end if;

  -- Avoid min(uuid): Postgres has no min(uuid) aggregate (42883), which broke convert.
  select count(*)::int
  into v_mapped_count
  from public.admission_program_offering_universities m
  join public.admission_awarding_universities u
    on u.id = m.awarding_university_id
   and u.institution_id = m.institution_id
  where m.institution_id = v_inst
    and m.admission_program_offering_id = p_admission_program_offering_id
    and m.status = 'ACTIVE'
    and u.status = 'ACTIVE';

  if v_mapped_count = 0 then
    -- Legacy offerings may have no mapping yet; leave null (blocked at confirm).
    v_univ_id := null;
  elsif v_mapped_count = 1 then
    select m.awarding_university_id
    into v_only_univ
    from public.admission_program_offering_universities m
    join public.admission_awarding_universities u
      on u.id = m.awarding_university_id
     and u.institution_id = m.institution_id
    where m.institution_id = v_inst
      and m.admission_program_offering_id = p_admission_program_offering_id
      and m.status = 'ACTIVE'
      and u.status = 'ACTIVE'
    limit 1;
    v_univ_id := coalesce(v_univ_id, v_only_univ);
  elsif v_univ_id is null then
    raise exception 'ADMISSIONS_VALIDATION: select an awarding university for this programme offering';
  end if;

  if v_univ_id is not null
     and not public.admission_awarding_university_allowed_for_offering(
       v_inst, p_admission_program_offering_id, v_univ_id
     ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  v_number := public.admissions_next_application_number(v_inst);

  insert into public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    awarding_university_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by
  ) values (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_univ_id,
    v_number,
    'DRAFT',
    null,
    auth.uid(),
    auth.uid()
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_CREATED',
    'ADMISSION_APPLICATION',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'applicant_id', v_row.applicant_id,
      'admission_program_offering_id', v_row.admission_program_offering_id,
      'awarding_university_id', v_row.awarding_university_id,
      'status', v_row.status
    )
  );

  return v_row;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- create_admission_offer — copy university from application
-- ---------------------------------------------------------------------------
create or replace function public.create_admission_offer(
  p_application_id uuid,
  p_valid_until timestamptz,
  p_conditions_text text,
  p_instructions_text text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_sel public.admission_selection_decisions%rowtype;
  v_row public.admission_offers%rowtype;
  v_number text;
  v_version integer;
begin
  if not public.is_admissions_offer_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  if v_app.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select an awarding university before creating an offer.';
  end if;
  if not public.admission_awarding_university_allowed_for_offering(
    v_inst, v_app.admission_program_offering_id, v_app.awarding_university_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  select * into v_sel
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;
  if not found or v_sel.decision <> 'SELECTED' then
    raise exception 'ADMISSIONS_VALIDATION: offer requires SELECTED decision';
  end if;

  if exists (
    select 1 from public.admission_offers o
    where o.application_id = p_application_id
      and o.institution_id = v_inst
      and o.status in ('DRAFT', 'ISSUED')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: an active offer already exists';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.admission_offers
  where application_id = p_application_id
    and institution_id = v_inst;

  v_number := public.admissions_next_offer_number(v_inst);

  insert into public.admission_offers (
    institution_id, application_id, selection_decision_id,
    admission_program_offering_id, awarding_university_id,
    offer_number, version, status,
    valid_until, conditions_text, instructions_text,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, v_sel.id,
    v_app.admission_program_offering_id, v_app.awarding_university_id,
    v_number, v_version, 'DRAFT',
    p_valid_until,
    nullif(btrim(coalesce(p_conditions_text, '')), ''),
    nullif(btrim(coalesce(p_instructions_text, '')), ''),
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_CREATED', null, 'DRAFT', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_CREATED',
    'ADMISSION_OFFER',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'offer_number', v_row.offer_number,
      'version', v_row.version,
      'awarding_university_id', v_row.awarding_university_id,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.create_admission_offer(uuid, timestamptz, text, text)
  from public, anon;
grant execute on function public.create_admission_offer(uuid, timestamptz, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- issue_admission_offer — snapshot awarding university
-- ---------------------------------------------------------------------------
create or replace function public.issue_admission_offer(
  p_offer_id uuid,
  p_letter_html text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_offers%rowtype;
  v_row public.admission_offers%rowtype;
  v_app record;
  v_offering record;
  v_intake record;
  v_cycle record;
  v_univ record;
  v_inst_name text;
  v_applicant_name text;
  v_letter text;
begin
  if not public.is_admissions_offer_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;
  if v_before.status = 'ISSUED' then
    return v_before;
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT offers can be issued';
  end if;
  if v_before.valid_until is null or v_before.valid_until <= now() then
    raise exception 'ADMISSIONS_VALIDATION: offer validity must be in the future';
  end if;

  select a.application_number, a.admission_program_offering_id, a.awarding_university_id,
         ap.first_name, ap.middle_name, ap.last_name
  into v_app
  from public.admission_applications a
  join public.admission_applicants ap
    on ap.id = a.applicant_id
   and ap.institution_id = a.institution_id
  where a.id = v_before.application_id
    and a.institution_id = v_inst;

  if v_app.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;
  if v_before.awarding_university_id is distinct from v_app.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: The accepted offer does not match the selected awarding university. Reissue the offer before confirming admission.';
  end if;

  select p.name, o.admission_intake_id into v_offering
  from public.admission_program_offerings o
  join public.programmes p
    on p.id = o.programme_id
   and p.institution_id = o.institution_id
  where o.id = v_before.admission_program_offering_id
    and o.institution_id = v_inst;

  select i.name, i.admission_cycle_id into v_intake
  from public.admission_intakes i
  where i.id = v_offering.admission_intake_id
    and i.institution_id = v_inst;

  select c.name into v_cycle
  from public.admission_cycles c
  where c.id = v_intake.admission_cycle_id
    and c.institution_id = v_inst;

  select u.code, u.name into v_univ
  from public.admission_awarding_universities u
  where u.id = v_app.awarding_university_id
    and u.institution_id = v_inst
    and u.status = 'ACTIVE';
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is inactive';
  end if;

  select name into v_inst_name
  from public.institutions
  where id = v_inst;

  v_applicant_name := btrim(concat_ws(' ',
    v_app.first_name,
    nullif(v_app.middle_name, ''),
    v_app.last_name
  ));

  v_letter := coalesce(
    nullif(btrim(coalesce(p_letter_html, '')), ''),
    format(
      $html$
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Admission Offer %s</title>
<style>
body{font-family:Georgia,serif;color:#1a1a1a;margin:2rem;line-height:1.5}
h1{font-size:1.5rem;margin:0 0 .5rem} .meta{color:#444;margin-bottom:1.5rem}
table{border-collapse:collapse;width:100%%;max-width:40rem}
td{padding:.35rem .5rem;border-bottom:1px solid #ddd;vertical-align:top}
td:first-child{font-weight:600;width:40%%}
</style></head><body>
<h1>Admission Offer</h1>
<p class="meta">%s</p>
<table>
<tr><td>Offer Number</td><td>%s</td></tr>
<tr><td>Applicant</td><td>%s</td></tr>
<tr><td>Application Number</td><td>%s</td></tr>
<tr><td>Programme</td><td>%s</td></tr>
<tr><td>Awarding University</td><td>%s</td></tr>
<tr><td>Intake</td><td>%s</td></tr>
<tr><td>Admission Cycle</td><td>%s</td></tr>
<tr><td>Valid Until</td><td>%s</td></tr>
</table>
</body></html>
$html$,
      v_before.offer_number,
      coalesce(v_inst_name, 'Institution'),
      v_before.offer_number,
      v_applicant_name,
      v_app.application_number,
      coalesce(v_offering.name, ''),
      coalesce(v_univ.name, ''),
      coalesce(v_intake.name, ''),
      coalesce(v_cycle.name, ''),
      to_char(v_before.valid_until at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
    )
  );

  update public.admission_offers
  set status = 'ISSUED',
      issued_at = now(),
      issued_by = auth.uid(),
      awarding_university_id = v_app.awarding_university_id,
      snapshot_applicant_name = v_applicant_name,
      snapshot_application_number = v_app.application_number,
      snapshot_programme_name = v_offering.name,
      snapshot_intake_name = v_intake.name,
      snapshot_cycle_name = v_cycle.name,
      snapshot_institution_name = v_inst_name,
      snapshot_awarding_university_name = v_univ.name,
      snapshot_awarding_university_code = v_univ.code,
      letter_html = v_letter,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_ISSUED', 'DRAFT', 'ISSUED', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_ISSUED',
    'ADMISSION_OFFER',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'offer_number', v_row.offer_number,
      'awarding_university_id', v_row.awarding_university_id,
      'issued_at', v_row.issued_at
    )
  );

  return v_row;
end;
$$;

revoke all on function public.issue_admission_offer(uuid, text)
  from public, anon;
grant execute on function public.issue_admission_offer(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- convert_admission_lead — pass awarding university into application create
-- ---------------------------------------------------------------------------
drop function if exists public.convert_admission_lead(
  uuid, uuid, uuid, boolean, text, text, text, text, text, text, date
);

create or replace function public.convert_admission_lead(
  p_lead_id uuid,
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_create_applicant boolean,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_date_of_birth date,
  p_awarding_university_id uuid default null
)
returns public.admission_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_application public.admission_applications%rowtype;
  v_offering_id uuid;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access to create applications';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;

  if v_lead.status = 'CONVERTED' then
    return v_lead;
  end if;

  if v_lead.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') then
    raise exception 'ADMISSIONS_VALIDATION: only open leads can be converted';
  end if;

  v_offering_id := coalesce(p_admission_program_offering_id, v_lead.admission_program_offering_id);
  if v_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: a programme offering is required for conversion';
  end if;

  if p_create_applicant then
    if length(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: email is required to create an applicant';
    end if;
    insert into public.admission_applicants (
      institution_id, first_name, middle_name, last_name,
      email, mobile, alternate_mobile, date_of_birth, status,
      created_by, updated_by
    ) values (
      v_inst,
      btrim(coalesce(nullif(btrim(coalesce(p_first_name, '')), ''), v_lead.first_name)),
      nullif(btrim(coalesce(p_middle_name, coalesce(v_lead.middle_name, ''))), ''),
      btrim(coalesce(nullif(btrim(coalesce(p_last_name, '')), ''), v_lead.last_name)),
      lower(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))),
      btrim(coalesce(nullif(btrim(coalesce(p_mobile, '')), ''), v_lead.mobile)),
      nullif(btrim(coalesce(p_alternate_mobile, coalesce(v_lead.alternate_mobile, ''))), ''),
      p_date_of_birth,
      'ACTIVE',
      auth.uid(), auth.uid()
    )
    returning * into v_applicant;

    perform public.admissions_crm_write_required_audit(
      'APPLICANT_CREATED',
      'ADMISSION_APPLICANT',
      v_applicant.id,
      null,
      jsonb_build_object(
        'id', v_applicant.id,
        'email', v_applicant.email,
        'mobile', v_applicant.mobile,
        'status', v_applicant.status
      )
    );
  else
    if p_applicant_id is null then
      raise exception 'ADMISSIONS_VALIDATION: applicant is required when not creating a new applicant';
    end if;
    select * into v_applicant
    from public.admission_applicants
    where id = p_applicant_id
      and institution_id = v_inst
      and status = 'ACTIVE';
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: applicant was not found in this institution';
    end if;
  end if;

  v_application := public.create_admission_application(
    v_applicant.id,
    v_offering_id,
    p_awarding_university_id
  );

  update public.admission_leads
  set status = 'CONVERTED',
      converted_applicant_id = v_applicant.id,
      converted_application_id = v_application.id,
      converted_at = now(),
      admission_program_offering_id = v_offering_id,
      programme_id = coalesce(programme_id, (
        select programme_id from public.admission_program_offerings where id = v_offering_id
      )),
      next_follow_up_at = null,
      updated_by = auth.uid()
  where id = v_lead.id
    and institution_id = v_inst
  returning * into v_lead;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CONVERTED',
    'ADMISSION_LEAD',
    v_lead.id,
    null,
    jsonb_build_object(
      'id', v_lead.id,
      'converted_applicant_id', v_lead.converted_applicant_id,
      'converted_application_id', v_lead.converted_application_id,
      'converted_at', v_lead.converted_at,
      'awarding_university_id', v_application.awarding_university_id
    )
  );

  return v_lead;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.convert_admission_lead(
  uuid, uuid, uuid, boolean, text, text, text, text, text, text, date, uuid
) from public, anon;
grant execute on function public.convert_admission_lead(
  uuid, uuid, uuid, boolean, text, text, text, text, text, text, date, uuid
) to authenticated;
