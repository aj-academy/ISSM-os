-- =============================================================================
-- ISSM-OS — Corrective Migration: Remove Booking Payment Management Module &
-- Replace with Counsellor External Booking Acknowledgement on Fee Discussion
--
-- ISSM-OS is not a payment management system. Booking payments are handled
-- externally; the assigned counsellor records external booking acknowledgement
-- with remarks on admission_fee_discussions and directly confirms admission
-- once all required stages and fee discussion are complete.
-- =============================================================================

-- 1. Defensive cleanup for environments (such as QA) that previously ran the
--    interim booking payment draft; safe no-op on clean Production databases.
do $$
begin
  if to_regclass('public.admission_booking_payments') is not null then
    drop trigger if exists admission_booking_payments_emit_domain_events_trg
      on public.admission_booking_payments;
  end if;
end $$;
drop function if exists public.admission_booking_payments_emit_domain_events();

-- 2. Remove any legacy booking payment RPCs, verifier helper & gate function (no-op on Prod)
drop function if exists public.verify_admission_booking_payment(uuid, text, text, text);
drop function if exists public.record_admission_booking_payment(uuid, numeric, date, text, text, text, text, text);
drop function if exists public.is_admissions_booking_payment_verifier();
drop function if exists public.admission_application_booking_payment_gate_ok(uuid);

-- 3. Remove any legacy booking payment tables & offering columns (no-op on Prod)
drop table if exists public.admission_booking_payment_events;
drop table if exists public.admission_booking_payments;

alter table public.admission_program_offerings
  drop constraint if exists admission_program_offerings_required_booking_amount_check,
  drop column if exists required_booking_amount,
  drop column if exists booking_currency_code;

-- 4. Ensure capability override check constraint remains bulk_lead_import only
delete from public.admission_staff_capability_overrides
where capability = 'booking_payment_verifier';

alter table public.admission_staff_capability_overrides
  drop constraint if exists admission_staff_capability_overrides_capability_check;
alter table public.admission_staff_capability_overrides
  add constraint admission_staff_capability_overrides_capability_check
  check (capability in ('bulk_lead_import'));

-- 5. Preserve Production domain event types (including LEAD_STATUS_CHANGED) + CAMPUS_VISIT_*
delete from public.admission_domain_events
where event_type in ('BOOKING_PAYMENT_VERIFIED', 'BOOKING_PAYMENT_REJECTED');

do $$
begin
  if to_regclass('public.admission_domain_events') is not null then
    alter table public.admission_domain_events
      drop constraint if exists admission_domain_events_type_check;
    alter table public.admission_domain_events
      add constraint admission_domain_events_type_check check (
        event_type in (
          'LEAD_CREATED','LEAD_ASSIGNED','LEAD_REASSIGNED','LEAD_QUALIFIED','LEAD_STATUS_CHANGED','LEAD_CONVERTED',
          'APPLICATION_CREATED','APPLICATION_INVITED','APPLICATION_STARTED','APPLICATION_SUBMITTED',
          'APPLICATION_DOCUMENTS_REQUIRED',
          'DOCUMENT_UPLOADED','DOCUMENT_UNDER_REVIEW','DOCUMENT_VERIFIED','DOCUMENT_REJECTED','DOCUMENT_REUPLOAD_REQUIRED',
          'ELIGIBILITY_REVIEW_STARTED','ELIGIBILITY_DECIDED',
          'ASSESSMENT_SCHEDULED','ASSESSMENT_RESCHEDULED','ASSESSMENT_COMPLETED','ASSESSMENT_PASSED','ASSESSMENT_FAILED','ASSESSMENT_CANCELLED',
          'INTERVIEW_SCHEDULED','INTERVIEW_RESCHEDULED','INTERVIEW_STARTED','INTERVIEW_COMPLETED','INTERVIEW_CANCELLED','INTERVIEW_NO_SHOW',
          'COUNSELLOR_DISCUSSION_SCHEDULED','COUNSELLOR_DISCUSSION_RESCHEDULED',
          'CAMPUS_VISIT_SCHEDULED','CAMPUS_VISIT_RESCHEDULED','CAMPUS_VISIT_CANCELLED',
          'FEE_DISCUSSION_SCHEDULED','FEE_DISCUSSION_RESCHEDULED',
          'SELECTION_RECORDED','SELECTION_SELECTED','SELECTION_WAITLISTED','SELECTION_REJECTED','SELECTION_HOLD',
          'OFFER_CREATED','OFFER_ISSUED','OFFER_REISSUED','OFFER_ACCEPTED','OFFER_DECLINED','OFFER_EXPIRED','OFFER_WITHDRAWN',
          'ADMISSION_CONFIRMED','ADMISSION_CANCELLED',
          'STUDENT_HANDOVER_STARTED','STUDENT_HANDOVER_COMPLETED','STUDENT_HANDOVER_NEEDS_REVIEW','STUDENT_HANDOVER_FAILED',
          'REMINDER_DUE'
        )
      );
  end if;
end $$;

-- 6. Add lightweight counsellor external-booking acknowledgement fields to admission_fee_discussions
alter table public.admission_fee_discussions
  add column if not exists external_booking_acknowledged boolean not null default false,
  add column if not exists external_booking_acknowledged_at timestamptz,
  add column if not exists external_booking_acknowledged_by uuid references public.users (id) on delete set null,
  add column if not exists external_booking_remarks text;

-- 7. Ownership-aware RPC for counsellor to acknowledge external booking completion with remarks
create or replace function public.record_external_booking_acknowledgement(
  p_application_id uuid,
  p_remarks text
)
returns public.admission_fee_discussions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_remarks text := btrim(coalesce(p_remarks, ''));
  v_before public.admission_fee_discussions%rowtype;
  v_after public.admission_fee_discussions%rowtype;
begin
  if auth.uid() is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;

  if not public.is_admissions_authorized_for_application_action(p_application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: not authorized to update fee discussion for this application';
  end if;

  if length(v_remarks) < 5 or length(v_remarks) > 1000 then
    raise exception 'ADMISSIONS_VALIDATION: external booking acknowledgement remarks are required (5 to 1000 characters)';
  end if;

  select * into v_before
  from public.admission_fee_discussions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: record and complete the fee discussion before acknowledging external booking';
  end if;

  if v_before.status <> 'COMPLETED' then
    raise exception 'ADMISSIONS_VALIDATION: fee discussion must be COMPLETED before acknowledging external booking';
  end if;

  update public.admission_fee_discussions
  set external_booking_acknowledged = true,
      external_booking_acknowledged_at = now(),
      external_booking_acknowledged_by = auth.uid(),
      external_booking_remarks = v_remarks,
      updated_by = auth.uid(),
      updated_at = now()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_after;

  perform public.admissions_crm_write_required_audit(
    'EXTERNAL_BOOKING_ACKNOWLEDGED',
    'ADMISSION_FEE_DISCUSSION',
    v_after.id,
    jsonb_build_object(
      'external_booking_acknowledged', v_before.external_booking_acknowledged
    ),
    jsonb_build_object(
      'application_id', p_application_id,
      'external_booking_acknowledged', true,
      'external_booking_remarks', v_remarks
    )
  );

  return v_after;
end;
$$;

revoke all on function public.record_external_booking_acknowledgement(uuid, text) from public, anon;
grant execute on function public.record_external_booking_acknowledgement(uuid, text) to authenticated;

-- 8. Fee Discussion Gate (replaces financial transaction gate; no payment verification required)
create or replace function public.admission_application_fee_discussion_gate_ok(
  p_application_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_fee_waived boolean;
begin
  -- Check if ROUND_4_FEES was explicitly waived by admin
  select exists (
    select 1
    from public.admission_journey_stage_events e
    where e.application_id = p_application_id
      and e.institution_id = v_inst
      and e.stage_id = 'ROUND_4_FEES'
      and e.action = 'WAIVE'
      and not exists (
        select 1 from public.admission_journey_stage_events later
        where later.application_id = p_application_id
          and later.institution_id = v_inst
          and later.stage_id = 'ROUND_4_FEES'
          and later.action = 'REOPEN'
          and later.performed_at > e.performed_at
      )
  ) into v_fee_waived;

  if v_fee_waived then
    return true;
  end if;

  return exists (
    select 1
    from public.admission_fee_discussions fd
    where fd.application_id = p_application_id
      and fd.institution_id = v_inst
      and fd.status = 'COMPLETED'
      and fd.external_booking_acknowledged = true
  );
end;
$$;

revoke all on function public.admission_application_fee_discussion_gate_ok(uuid) from public, anon;
grant execute on function public.admission_application_fee_discussion_gate_ok(uuid) to authenticated;

-- 9. Update Confirmation Gate & confirm_admission to use Fee Discussion + External Booking Acknowledgement
create or replace function public.admission_application_confirmation_gate_ok(
  p_application_id uuid,
  p_accepted_offer_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_review public.admission_eligibility_reviews%rowtype;
  v_sel public.admission_selection_decisions%rowtype;
  v_offer public.admission_offers%rowtype;
  v_map record;
  v_latest_result text;
  v_required_rounds integer;
  v_completed_rounds integer;
  v_capacity integer;
  v_confirmed integer;
begin
  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst;
  if not found or v_app.status <> 'SUBMITTED' then
    return false;
  end if;

  select * into v_review
  from public.admission_eligibility_reviews
  where application_id = p_application_id
    and institution_id = v_inst;
  if not found or v_review.status not in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE') then
    return false;
  end if;

  for v_map in
    select pa.id
    from public.admission_program_assessments pa
    where pa.institution_id = v_inst
      and pa.admission_program_offering_id = v_app.admission_program_offering_id
      and pa.status = 'ACTIVE'
      and pa.requirement_level = 'REQUIRED'
  loop
    select a.result into v_latest_result
    from public.admission_assessment_attempts a
    where a.application_id = p_application_id
      and a.program_assessment_id = v_map.id
      and a.institution_id = v_inst
      and a.attempt_status = 'COMPLETED'
    order by a.attempt_number desc
    limit 1;
    if v_latest_result is distinct from 'PASS' then
      return false;
    end if;
  end loop;

  select count(*) into v_required_rounds
  from public.admission_interview_rounds r
  where r.institution_id = v_inst
    and r.admission_program_offering_id = v_app.admission_program_offering_id
    and r.status = 'ACTIVE'
    and r.is_required = true;

  if v_required_rounds > 0 then
    select count(distinct r.id) into v_completed_rounds
    from public.admission_interview_rounds r
    where r.institution_id = v_inst
      and r.admission_program_offering_id = v_app.admission_program_offering_id
      and r.status = 'ACTIVE'
      and r.is_required = true
      and exists (
        select 1
        from public.admission_interviews i
        where i.application_id = p_application_id
          and i.interview_round_id = r.id
          and i.institution_id = v_inst
          and i.status = 'COMPLETED'
      );
    if v_completed_rounds < v_required_rounds then
      return false;
    end if;
  end if;

  select * into v_sel
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst;
  if not found or v_sel.decision <> 'SELECTED' then
    return false;
  end if;

  select * into v_offer
  from public.admission_offers
  where id = p_accepted_offer_id
    and institution_id = v_inst;
  if not found
     or v_offer.application_id is distinct from p_application_id
     or v_offer.status <> 'ACCEPTED'
     or v_offer.selection_decision_id is distinct from v_sel.id
     or v_offer.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
    return false;
  end if;

  if not public.admission_application_fee_discussion_gate_ok(p_application_id) then
    return false;
  end if;

  select seat_capacity into v_capacity
  from public.admission_program_offerings
  where id = v_app.admission_program_offering_id
    and institution_id = v_inst;

  if v_capacity is not null then
    select count(*) into v_confirmed
    from public.admission_confirmations c
    where c.institution_id = v_inst
      and c.admission_program_offering_id = v_app.admission_program_offering_id
      and c.status = 'CONFIRMED';
    if coalesce(v_confirmed, 0) >= v_capacity then
      return false;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.admission_application_confirmation_gate_ok(uuid, uuid) from public, anon;
grant execute on function public.admission_application_confirmation_gate_ok(uuid, uuid) to authenticated;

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
  if not public.is_admissions_authorized_for_application_action(p_application_id) then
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

  if not public.admission_application_fee_discussion_gate_ok(p_application_id) then
    raise exception 'ADMISSIONS_VALIDATION: completed fee discussion and external booking acknowledgement are required before confirmation';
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
