-- ISSM College OS
-- Awarding University: confirm_admission + finalize_admission_student_handover.

create or replace function public.confirm_admission(
  p_application_id uuid,
  p_remarks text
)
returns public.admission_confirmations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_sel public.admission_selection_decisions%rowtype;
  v_offer public.admission_offers%rowtype;
  v_review public.admission_eligibility_reviews%rowtype;
  v_existing public.admission_confirmations%rowtype;
  v_row public.admission_confirmations%rowtype;
  v_univ public.admission_awarding_universities%rowtype;
  v_univ_map public.admission_program_offering_universities%rowtype;
  v_number text;
  v_offering record;
  v_intake record;
  v_cycle record;
  v_applicant record;
  v_inst_name text;
  v_applicant_name text;
  v_capacity integer;
  v_confirmed integer;
  v_univ_capacity integer;
  v_univ_confirmed integer;
  v_letter text;
begin
  if not public.is_admissions_confirmation_manager() then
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
  if v_app.status = 'CANCELLED' then
    raise exception 'ADMISSIONS_VALIDATION: cancelled applications cannot be confirmed';
  end if;
  if v_app.status <> 'SUBMITTED' then
    raise exception 'ADMISSIONS_VALIDATION: only submitted applications can be confirmed';
  end if;

  select * into v_existing
  from public.admission_confirmations
  where application_id = p_application_id
    and institution_id = v_inst
    and status = 'CONFIRMED'
  for update;
  if found then
    return v_existing;
  end if;

  if v_app.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;

  select * into v_univ
  from public.admission_awarding_universities
  where id = v_app.awarding_university_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;
  if v_univ.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is inactive';
  end if;

  select * into v_univ_map
  from public.admission_program_offering_universities
  where institution_id = v_inst
    and admission_program_offering_id = v_app.admission_program_offering_id
    and awarding_university_id = v_app.awarding_university_id
    and status = 'ACTIVE'
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  select * into v_sel
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;
  if not found or v_sel.decision <> 'SELECTED' then
    raise exception 'ADMISSIONS_VALIDATION: selection must be SELECTED';
  end if;

  select * into v_offer
  from public.admission_offers
  where application_id = p_application_id
    and institution_id = v_inst
    and status = 'ACCEPTED'
  order by accepted_at desc nulls last, version desc
  limit 1
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: an ACCEPTED offer is required';
  end if;
  if v_offer.selection_decision_id is distinct from v_sel.id then
    raise exception 'ADMISSIONS_VALIDATION: accepted offer does not match selection decision';
  end if;
  if v_offer.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
    raise exception 'ADMISSIONS_VALIDATION: accepted offer programme does not match application';
  end if;
  if v_offer.awarding_university_id is distinct from v_app.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: The accepted offer does not match the selected awarding university. Reissue the offer before confirming admission.';
  end if;

  -- Lock offering for overall capacity race safety
  select o.id, p.name, o.admission_intake_id, o.seat_capacity
  into v_offering
  from public.admission_program_offerings o
  join public.programmes p
    on p.id = o.programme_id
   and p.institution_id = o.institution_id
  where o.id = v_app.admission_program_offering_id
    and o.institution_id = v_inst
  for update of o;

  v_capacity := v_offering.seat_capacity;
  select count(*) into v_confirmed
  from public.admission_confirmations c
  where c.institution_id = v_inst
    and c.admission_program_offering_id = v_app.admission_program_offering_id
    and c.status = 'CONFIRMED';
  if v_capacity is not null and coalesce(v_confirmed, 0) >= v_capacity then
    raise exception 'ADMISSIONS_VALIDATION: programme offering seat capacity (%) is exhausted',
      v_capacity;
  end if;

  -- University-specific capacity (NULL = unlimited for that university)
  v_univ_capacity := v_univ_map.seat_capacity;
  select count(*) into v_univ_confirmed
  from public.admission_confirmations c
  where c.institution_id = v_inst
    and c.admission_program_offering_id = v_app.admission_program_offering_id
    and c.awarding_university_id = v_app.awarding_university_id
    and c.status = 'CONFIRMED';
  if v_univ_capacity is not null and coalesce(v_univ_confirmed, 0) >= v_univ_capacity then
    raise exception 'ADMISSIONS_VALIDATION: awarding university seat capacity (%) is exhausted',
      v_univ_capacity;
  end if;

  if not public.admission_application_required_documents_complete(p_application_id) then
    raise exception 'ADMISSIONS_VALIDATION: required documents must be verified before confirmation';
  end if;

  if not public.admission_application_confirmation_gate_ok(p_application_id, v_offer.id) then
    raise exception 'ADMISSIONS_VALIDATION: application is not ready for admission confirmation';
  end if;

  select * into v_review
  from public.admission_eligibility_reviews
  where application_id = p_application_id
    and institution_id = v_inst;

  select i.name, i.admission_cycle_id into v_intake
  from public.admission_intakes i
  where i.id = v_offering.admission_intake_id
    and i.institution_id = v_inst;

  select c.name into v_cycle
  from public.admission_cycles c
  where c.id = v_intake.admission_cycle_id
    and c.institution_id = v_inst;

  select ap.first_name, ap.middle_name, ap.last_name
  into v_applicant
  from public.admission_applicants ap
  where ap.id = v_app.applicant_id
    and ap.institution_id = v_inst;

  select name into v_inst_name from public.institutions where id = v_inst;

  v_applicant_name := btrim(concat_ws(' ',
    v_applicant.first_name,
    nullif(v_applicant.middle_name, ''),
    v_applicant.last_name
  ));

  v_number := public.admissions_next_admission_number(v_inst);

  v_letter := format(
    $html$
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Admission Confirmation %s</title>
<style>
body{font-family:Georgia,serif;color:#1a1a1a;margin:2rem;line-height:1.5}
h1{font-size:1.5rem;margin:0 0 .5rem} .meta{color:#444;margin-bottom:1.5rem}
table{border-collapse:collapse;width:100%%;max-width:40rem}
td{padding:.35rem .5rem;border-bottom:1px solid #ddd;vertical-align:top}
td:first-child{font-weight:600;width:40%%}
.conditions{margin-top:1.5rem;padding:1rem;border:1px solid #ccc;background:#fafafa}
</style></head><body>
<h1>Admission Confirmation</h1>
<p class="meta">%s</p>
<table>
<tr><td>Admission Number</td><td>%s</td></tr>
<tr><td>Applicant</td><td>%s</td></tr>
<tr><td>Application Number</td><td>%s</td></tr>
<tr><td>Programme</td><td>%s</td></tr>
<tr><td>Awarding University</td><td>%s</td></tr>
<tr><td>Intake</td><td>%s</td></tr>
<tr><td>Admission Cycle</td><td>%s</td></tr>
<tr><td>Accepted Offer</td><td>%s (v%s)</td></tr>
<tr><td>Confirmed At</td><td>%s</td></tr>
</table>
%s
<p style="margin-top:2rem">This confirmation is not a student record. Student provisioning follows separately.</p>
</body></html>
$html$,
    v_number,
    coalesce(v_inst_name, 'Institution'),
    v_number,
    v_applicant_name,
    v_app.application_number,
    coalesce(v_offering.name, ''),
    coalesce(v_univ.name, ''),
    coalesce(v_intake.name, ''),
    coalesce(v_cycle.name, ''),
    v_offer.offer_number,
    v_offer.version::text,
    to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC'),
    case
      when v_review.status = 'CONDITIONALLY_ELIGIBLE'
           and length(btrim(coalesce(v_review.conditions, ''))) > 0
        then format(
          '<div class="conditions"><strong>Outstanding conditions</strong><p>%s</p></div>',
          v_review.conditions
        )
      else ''
    end
  );

  insert into public.admission_confirmations (
    institution_id, application_id, applicant_id, admission_program_offering_id,
    awarding_university_id,
    selection_decision_id, accepted_offer_id, admission_number, status,
    confirmed_at, confirmed_by, confirmation_remarks, outstanding_conditions,
    snapshot_applicant_name, snapshot_application_number, snapshot_programme_name,
    snapshot_intake_name, snapshot_cycle_name, snapshot_institution_name,
    snapshot_awarding_university_name, snapshot_awarding_university_code,
    snapshot_offer_number, snapshot_offer_version, letter_html,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, v_app.applicant_id, v_app.admission_program_offering_id,
    v_app.awarding_university_id,
    v_sel.id, v_offer.id, v_number, 'CONFIRMED',
    now(), auth.uid(),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    case
      when v_review.status = 'CONDITIONALLY_ELIGIBLE'
        then nullif(btrim(coalesce(v_review.conditions, '')), '')
      else null
    end,
    v_applicant_name, v_app.application_number, coalesce(v_offering.name, ''),
    v_intake.name, v_cycle.name, v_inst_name,
    v_univ.name, v_univ.code,
    v_offer.offer_number, v_offer.version, v_letter,
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  insert into public.admission_confirmation_events (
    institution_id, confirmation_id, event_type, remarks, performed_by
  ) values (
    v_inst, v_row.id, 'ADMISSION_CONFIRMED',
    nullif(btrim(coalesce(p_remarks, '')), ''), auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'ADMISSION_CONFIRMED',
    'ADMISSION_CONFIRMATION',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'admission_number', v_row.admission_number,
      'accepted_offer_id', v_row.accepted_offer_id,
      'awarding_university_id', v_row.awarding_university_id,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.confirm_admission(uuid, text) from public, anon;
grant execute on function public.confirm_admission(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- finalize_admission_student_handover — university-specific academic mapping
-- ---------------------------------------------------------------------------
create or replace function public.finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_offering public.admission_program_offerings%rowtype;
  v_map public.admission_offering_academic_mappings%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_user public.users%rowtype;
  v_student public.student_profiles%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_full_name text;
  v_student_created boolean := false;
  v_enrol_created boolean := false;
  v_handover_exists boolean := false;
begin
  if not public.is_admissions_confirmation_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be handed over';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  if v_app.awarding_university_id is distinct from v_conf.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: application awarding university does not match confirmation';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  select * into v_offering
  from public.admission_program_offerings
  where id = v_conf.admission_program_offering_id
    and institution_id = v_inst;

  select * into v_map
  from public.admission_offering_academic_mappings
  where admission_program_offering_id = v_conf.admission_program_offering_id
    and awarding_university_id = v_conf.awarding_university_id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select * into v_user
  from public.users
  where id = p_user_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: resolved user was not found in this institution';
  end if;
  if v_user.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: resolved user is not ACTIVE';
  end if;

  if v_applicant.user_id is null then
    update public.admission_applicants
    set user_id = p_user_id,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_applicant.id
      and institution_id = v_inst;
  elsif v_applicant.user_id is distinct from p_user_id then
    raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
  end if;

  v_full_name := btrim(concat_ws(' ',
    v_applicant.first_name,
    nullif(v_applicant.middle_name, ''),
    v_applicant.last_name
  ));

  select * into v_student
  from public.student_profiles
  where user_id = p_user_id
  for update;

  if found then
    if v_student.institution_id is distinct from v_inst then
      raise exception 'ADMISSIONS_VALIDATION: CROSS_INSTITUTION_IDENTITY';
    end if;
    if lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_applicant.email))
       and lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_user.email)) then
      if lower(btrim(coalesce(v_user.email, ''))) is distinct from lower(btrim(v_applicant.email)) then
        raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
      end if;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  select * into v_enrol
  from public.student_academic_enrolments
  where student_profile_id = v_student.id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;

  if found then
    if v_enrol.programme_id is distinct from v_map.programme_id
       or v_enrol.batch_id is distinct from v_map.batch_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
    if v_enrol.awarding_university_id is null then
      update public.student_academic_enrolments
      set awarding_university_id = v_conf.awarding_university_id,
          updated_at = now()
      where id = v_enrol.id
        and institution_id = v_inst
      returning * into v_enrol;
    elsif v_enrol.awarding_university_id is distinct from v_conf.awarding_university_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
  else
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id,
      semester_id, section_id, awarding_university_id, status, effective_from,
      created_by
    ) values (
      v_inst, v_student.id, v_map.programme_id, v_map.batch_id,
      v_map.semester_id, v_map.section_id, v_conf.awarding_university_id,
      'ACTIVE', current_date,
      auth.uid()
    )
    returning * into v_enrol;
    v_enrol_created := true;
  end if;

  if not v_handover_exists then
    insert into public.admission_student_handovers (
      institution_id, admission_confirmation_id, application_id, applicant_id,
      user_id, student_profile_id, admission_program_offering_id, programme_id,
      academic_batch_id, academic_semester_id, academic_section_id,
      academic_enrollment_id, status, started_at, completed_at,
      created_by, updated_by
    ) values (
      v_inst, p_confirmation_id, v_conf.application_id, v_conf.applicant_id,
      p_user_id, v_student.id, v_conf.admission_program_offering_id, v_map.programme_id,
      v_map.batch_id, v_map.semester_id, v_map.section_id,
      v_enrol.id, 'COMPLETED', now(), now(),
      auth.uid(), auth.uid()
    )
    returning * into v_handover;
  else
    update public.admission_student_handovers
    set user_id = p_user_id,
        student_profile_id = v_student.id,
        programme_id = v_map.programme_id,
        academic_batch_id = v_map.batch_id,
        academic_semester_id = v_map.semester_id,
        academic_section_id = v_map.section_id,
        academic_enrollment_id = v_enrol.id,
        status = 'COMPLETED',
        failure_code = null,
        failure_reason = null,
        failed_at = null,
        started_at = coalesce(started_at, now()),
        completed_at = now(),
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_handover.id
      and institution_id = v_inst
    returning * into v_handover;
  end if;

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values
    (v_inst, v_handover.id, 'HANDOVER_STARTED', null, auth.uid()),
    (
      v_inst, v_handover.id,
      case when v_student_created then 'STUDENT_PROFILE_CREATED' else 'STUDENT_PROFILE_REUSED' end,
      v_student.register_number, auth.uid()
    ),
    (
      v_inst, v_handover.id,
      case when v_enrol_created then 'ACADEMIC_ENROLLMENT_CREATED' else 'ACADEMIC_ENROLLMENT_REUSED' end,
      null, auth.uid()
    ),
    (v_inst, v_handover.id, 'HANDOVER_COMPLETED', null, auth.uid());

  perform public.admissions_crm_write_required_audit(
    'STUDENT_HANDOVER_COMPLETED',
    'ADMISSION_STUDENT_HANDOVER',
    v_handover.id,
    null,
    jsonb_build_object(
      'id', v_handover.id,
      'confirmation_id', v_handover.admission_confirmation_id,
      'user_id', v_handover.user_id,
      'student_profile_id', v_handover.student_profile_id,
      'academic_enrollment_id', v_handover.academic_enrollment_id,
      'awarding_university_id', v_conf.awarding_university_id,
      'status', v_handover.status
    )
  );

  return v_handover;
end;
$$;

revoke all on function public.finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;
