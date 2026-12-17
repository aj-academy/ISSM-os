-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 1: Application Simplification)
--
-- 1. Automatically establishes ELIGIBLE upon successful application submission
--    via an AFTER INSERT OR UPDATE trigger on admission_applications.
--    - Preserves all historical applications (does not backfill or modify existing rows).
--    - Preserves any existing eligibility review (ON CONFLICT DO NOTHING) and
--      authorized NOT_ELIGIBLE / CONDITIONALLY_ELIGIBLE decisions.
-- 2. Makes documents optional and non-blocking in server-side progression gates
--    (admission_application_selection_gate_ok, admission_application_confirmation_gate_ok)
--    while retaining all document tables, request links, upload, verification,
--    rejection, and history intact.
-- =============================================================================

create or replace function public.admissions_auto_establish_eligibility_on_submit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_review_id uuid;
  v_actor uuid;
begin
  if new.status <> 'SUBMITTED' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'SUBMITTED' then
    return new;
  end if;

  v_actor := coalesce(new.updated_by, new.created_by, auth.uid());

  insert into public.admission_eligibility_reviews (
    institution_id,
    application_id,
    status,
    decision_reason,
    reviewed_by,
    reviewed_at,
    created_by,
    updated_by
  )
  values (
    new.institution_id,
    new.id,
    'ELIGIBLE',
    'Automatically established upon application submission',
    v_actor,
    now(),
    v_actor,
    v_actor
  )
  on conflict (application_id) do nothing
  returning id into v_review_id;

  if v_review_id is not null then
    insert into public.admission_eligibility_events (
      institution_id,
      eligibility_review_id,
      from_status,
      to_status,
      reason,
      remarks,
      performed_by,
      performed_at
    )
    values (
      new.institution_id,
      v_review_id,
      null,
      'ELIGIBLE',
      'Automatically established upon application submission',
      'Auto-established by approved admission journey submission trigger.',
      v_actor,
      now()
    );
  end if;

  return new;
end;
$$;

revoke all on function public.admissions_auto_establish_eligibility_on_submit()
  from public, anon, authenticated;

comment on function public.admissions_auto_establish_eligibility_on_submit() is
  'Automatically establishes ELIGIBLE upon new application submission without modifying historical rows or overwriting authorized ineligibility exceptions.';

drop trigger if exists admission_applications_auto_eligibility_on_submit
  on public.admission_applications;

create trigger admission_applications_auto_eligibility_on_submit
  after insert or update of status on public.admission_applications
  for each row
  execute function public.admissions_auto_establish_eligibility_on_submit();

-- ---------------------------------------------------------------------------
-- Refine Selection Gate: Documents are optional & non-blocking; Eligibility
-- (ELIGIBLE / CONDITIONALLY_ELIGIBLE), Assessments, and Interviews remain enforced.
-- ---------------------------------------------------------------------------
create or replace function public.admission_application_selection_gate_ok(p_application_id uuid)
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
  v_map record;
  v_latest_result text;
  v_required_rounds integer;
  v_completed_rounds integer;
begin
  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst;
  if not found or v_app.status <> 'SUBMITTED' then
    return false;
  end if;

  -- Documents are optional and non-blocking in the approved admission journey.
  -- Eligibility remains enforced so authorized NOT_ELIGIBLE exceptions still block.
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

  return true;
end;
$$;

revoke all on function public.admission_application_selection_gate_ok(uuid)
  from public, anon;
grant execute on function public.admission_application_selection_gate_ok(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Refine Confirmation Gate (Stage 1): Documents are optional & non-blocking.
-- (Subsequent confirmation-gate migration adds completed fee discussion & external booking acknowledgement checks.)
-- ---------------------------------------------------------------------------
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

  -- Documents are optional and non-blocking in the approved admission journey.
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

revoke all on function public.admission_application_confirmation_gate_ok(uuid, uuid)
  from public, anon;
grant execute on function public.admission_application_confirmation_gate_ok(uuid, uuid)
  to authenticated;
