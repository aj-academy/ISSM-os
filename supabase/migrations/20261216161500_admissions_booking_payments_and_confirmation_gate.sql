-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 6: Fee Discussion,
-- Structured Booking Payments & Final Confirmation Gate)
--
-- 1. Adds configurable required_booking_amount & booking_currency_code per
--    programme offering (admission_program_offerings).
-- 2. Creates admission_booking_payments & append-only admission_booking_payment_events.
-- 3. Separates record_admission_booking_payment (always PENDING_VERIFICATION) from
--    verify_admission_booking_payment (designated authorization required — never
--    assumes a recorded payment is verified!).
-- 4. Updates admission_application_confirmation_gate_ok & confirm_admission to:
--    - Authorize via is_admissions_authorized_for_application_action (allowing
--      assigned counsellors to confirm owned applications once all gates pass).
--    - Require completed fee discussion (or admin ROUND_4_FEES waiver).
--    - Require verified booking payment(s) covering required_booking_amount.
--    - Keep documents optional & non-blocking.
--    - Preserve accepted-offer consistency, awarding university & campus mapping,
--      duplicate prevention, seat capacity, admission number & confirmation letter,
--      and existing Academics handover workflow.
-- =============================================================================

alter table public.admission_program_offerings
  add column if not exists required_booking_amount numeric(12, 2) not null default 0,
  add column if not exists booking_currency_code text not null default 'INR';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admission_program_offerings_required_booking_amount_check'
  ) then
    alter table public.admission_program_offerings
      add constraint admission_program_offerings_required_booking_amount_check
      check (required_booking_amount >= 0);
  end if;
end $$;

create table if not exists public.admission_booking_payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  fee_discussion_id uuid references public.admission_fee_discussions (id) on delete set null,
  required_amount numeric(12, 2) not null default 0 check (required_amount >= 0),
  amount_received numeric(12, 2) not null check (amount_received > 0),
  currency_code text not null default 'INR',
  payment_date date not null,
  payment_mode text not null check (
    payment_mode in ('UPI', 'BANK_TRANSFER', 'CARD', 'CASH', 'CHEQUE', 'DD', 'ONLINE_GATEWAY', 'OTHER')
  ),
  transaction_reference text not null check (length(btrim(transaction_reference)) > 0),
  receipt_reference text,
  verification_status text not null default 'PENDING_VERIFICATION' check (
    verification_status in ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED')
  ),
  verified_by uuid references public.users (id) on delete restrict,
  verified_at timestamptz,
  verification_remarks text,
  reconciliation_source text,
  recorded_by uuid not null references public.users (id) on delete restrict,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_booking_payments_app_inst_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_booking_payments_verified_meta_check check (
    (verification_status = 'PENDING_VERIFICATION' and verified_at is null)
    or (verification_status in ('VERIFIED', 'REJECTED') and verified_at is not null and verified_by is not null)
  )
);

create index if not exists admission_booking_payments_app_idx
  on public.admission_booking_payments (institution_id, application_id, verification_status);

create unique index if not exists admission_booking_payments_txn_ref_uidx
  on public.admission_booking_payments (institution_id, lower(btrim(transaction_reference)))
  where verification_status <> 'REJECTED';

drop trigger if exists admission_booking_payments_set_updated_at
  on public.admission_booking_payments;
create trigger admission_booking_payments_set_updated_at
  before update on public.admission_booking_payments
  for each row execute function public.set_updated_at();

alter table public.admission_booking_payments enable row level security;
alter table public.admission_booking_payments force row level security;
revoke all on table public.admission_booking_payments from public, anon, authenticated;
grant select on table public.admission_booking_payments to authenticated;

drop policy if exists admission_booking_payments_select_scoped on public.admission_booking_payments;
create policy admission_booking_payments_select_scoped
  on public.admission_booking_payments for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_application_visible_to_current_user(application_id)
  );

create table if not exists public.admission_booking_payment_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  booking_payment_id uuid not null references public.admission_booking_payments (id) on delete restrict,
  event_type text not null check (event_type in ('RECORDED', 'VERIFIED', 'REJECTED')),
  from_status text,
  to_status text not null,
  remarks text,
  reconciliation_source text,
  performed_by uuid not null references public.users (id) on delete restrict,
  performed_at timestamptz not null default now()
);

create index if not exists admission_booking_payment_events_payment_idx
  on public.admission_booking_payment_events (booking_payment_id, performed_at desc);

alter table public.admission_booking_payment_events enable row level security;
alter table public.admission_booking_payment_events force row level security;
revoke all on table public.admission_booking_payment_events from public, anon, authenticated;
grant select on table public.admission_booking_payment_events to authenticated;

drop policy if exists admission_booking_payment_events_select_scoped on public.admission_booking_payment_events;
create policy admission_booking_payment_events_select_scoped
  on public.admission_booking_payment_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1 from public.admission_booking_payments p
      where p.id = admission_booking_payment_events.booking_payment_id
        and public.admissions_application_visible_to_current_user(p.application_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Helper: Designated Booking Payment Verifier (NEVER regular counsellor self-verify)
-- ---------------------------------------------------------------------------
-- Allow designated 'booking_payment_verifier' capability override on admission_staff_capability_overrides
alter table public.admission_staff_capability_overrides
  drop constraint if exists admission_staff_capability_overrides_capability_check;
alter table public.admission_staff_capability_overrides
  add constraint admission_staff_capability_overrides_capability_check
  check (capability in ('bulk_lead_import', 'booking_payment_verifier'));

create or replace function public.is_admissions_booking_payment_verifier()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      public.is_admissions_portfolio_admin()
      and not exists (
        select 1
        from public.admissions_staff_memberships m
        where m.institution_id = public.current_app_user_institution_id()
          and m.user_id = auth.uid()
          and m.status = 'ACTIVE'
          and m.role_code = 'COUNSELLOR'
      )
    )
    or exists (
      select 1
      from public.admission_staff_capability_overrides o
      where o.institution_id = public.current_app_user_institution_id()
        and o.staff_user_id = auth.uid()
        and o.capability = 'booking_payment_verifier'
        and o.allowed = true
    );
$$;

revoke all on function public.is_admissions_booking_payment_verifier() from public, anon;
grant execute on function public.is_admissions_booking_payment_verifier() to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: Record Booking Payment (ALWAYS starts as PENDING_VERIFICATION)
-- ---------------------------------------------------------------------------
create or replace function public.record_admission_booking_payment(
  p_application_id uuid,
  p_amount_received numeric,
  p_payment_date date,
  p_payment_mode text,
  p_transaction_reference text,
  p_receipt_reference text default null,
  p_currency_code text default null,
  p_remarks text default null
)
returns public.admission_booking_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_offering public.admission_program_offerings%rowtype;
  v_fee_id uuid;
  v_row public.admission_booking_payments%rowtype;
begin
  if auth.uid() is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;

  if not public.is_admissions_authorized_for_application_action(p_application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: not authorized to record booking payment for this application';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;

  if not found or v_app.status <> 'SUBMITTED' then
    raise exception 'ADMISSIONS_VALIDATION: booking payment requires a submitted application';
  end if;

  select * into v_offering
  from public.admission_program_offerings
  where id = v_app.admission_program_offering_id
    and institution_id = v_inst;

  select id into v_fee_id
  from public.admission_fee_discussions
  where application_id = p_application_id
    and institution_id = v_inst;

  if p_amount_received is null or p_amount_received <= 0 then
    raise exception 'ADMISSIONS_VALIDATION: amount received must be greater than zero';
  end if;

  if length(btrim(coalesce(p_transaction_reference, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: transaction reference is required';
  end if;

  insert into public.admission_booking_payments (
    institution_id,
    application_id,
    fee_discussion_id,
    required_amount,
    amount_received,
    currency_code,
    payment_date,
    payment_mode,
    transaction_reference,
    receipt_reference,
    verification_status,
    recorded_by,
    recorded_at
  ) values (
    v_inst,
    p_application_id,
    v_fee_id,
    coalesce(v_offering.required_booking_amount, 0),
    p_amount_received,
    coalesce(nullif(btrim(p_currency_code), ''), v_offering.booking_currency_code, 'INR'),
    coalesce(p_payment_date, current_date),
    p_payment_mode,
    btrim(p_transaction_reference),
    nullif(btrim(coalesce(p_receipt_reference, '')), ''),
    'PENDING_VERIFICATION',
    auth.uid(),
    now()
  )
  returning * into v_row;

  insert into public.admission_booking_payment_events (
    institution_id, booking_payment_id, event_type, from_status, to_status, remarks, performed_by, performed_at
  ) values (
    v_inst, v_row.id, 'RECORDED', null, 'PENDING_VERIFICATION',
    nullif(btrim(coalesce(p_remarks, '')), ''), auth.uid(), now()
  );

  perform public.admissions_crm_write_required_audit(
    'BOOKING_PAYMENT_RECORDED',
    'ADMISSION_BOOKING_PAYMENT',
    v_row.id,
    null,
    jsonb_build_object(
      'application_id', p_application_id,
      'amount_received', v_row.amount_received,
      'payment_mode', v_row.payment_mode,
      'transaction_reference', v_row.transaction_reference,
      'verification_status', v_row.verification_status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.record_admission_booking_payment(uuid, numeric, date, text, text, text, text, text)
  from public, anon;
grant execute on function public.record_admission_booking_payment(uuid, numeric, date, text, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: Verify or Reject Booking Payment (Designated Authorization Required)
-- ---------------------------------------------------------------------------
create or replace function public.verify_admission_booking_payment(
  p_payment_id uuid,
  p_decision text,
  p_remarks text,
  p_reconciliation_source text default 'MANUAL_DESIGNATED_VERIFIER'
)
returns public.admission_booking_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_booking_payments%rowtype;
  v_after public.admission_booking_payments%rowtype;
  v_remarks text := btrim(coalesce(p_remarks, ''));
begin
  if auth.uid() is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;

  if not public.is_admissions_booking_payment_verifier() then
    raise exception 'ADMISSIONS_FORBIDDEN: designated booking payment verification authority is required';
  end if;

  if p_decision not in ('VERIFIED', 'REJECTED') then
    raise exception 'ADMISSIONS_VALIDATION: decision must be VERIFIED or REJECTED';
  end if;

  if length(v_remarks) < 5 or length(v_remarks) > 1000 then
    raise exception 'ADMISSIONS_VALIDATION: verification remarks are mandatory (5 to 1000 characters)';
  end if;

  select * into v_before
  from public.admission_booking_payments
  where id = p_payment_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: booking payment was not found';
  end if;

  if v_before.verification_status <> 'PENDING_VERIFICATION' then
    raise exception 'ADMISSIONS_VALIDATION: booking payment has already been finalized (%)', v_before.verification_status;
  end if;

  update public.admission_booking_payments
  set verification_status = p_decision,
      verified_by = auth.uid(),
      verified_at = now(),
      verification_remarks = v_remarks,
      reconciliation_source = coalesce(nullif(btrim(p_reconciliation_source), ''), 'MANUAL_DESIGNATED_VERIFIER')
  where id = p_payment_id
    and institution_id = v_inst
  returning * into v_after;

  insert into public.admission_booking_payment_events (
    institution_id, booking_payment_id, event_type, from_status, to_status,
    remarks, reconciliation_source, performed_by, performed_at
  ) values (
    v_inst, v_after.id, p_decision, v_before.verification_status, p_decision,
    v_remarks, v_after.reconciliation_source, auth.uid(), now()
  );

  perform public.admissions_crm_write_required_audit(
    case when p_decision = 'VERIFIED' then 'BOOKING_PAYMENT_VERIFIED' else 'BOOKING_PAYMENT_REJECTED' end,
    'ADMISSION_BOOKING_PAYMENT',
    v_after.id,
    jsonb_build_object('verification_status', v_before.verification_status),
    jsonb_build_object(
      'verification_status', v_after.verification_status,
      'verification_remarks', v_remarks,
      'reconciliation_source', v_after.reconciliation_source
    )
  );

  return v_after;
end;
$$;

revoke all on function public.verify_admission_booking_payment(uuid, text, text, text)
  from public, anon;
grant execute on function public.verify_admission_booking_payment(uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Helper: Fee Discussion + Verified Booking Payment Gate
-- ---------------------------------------------------------------------------
create or replace function public.admission_application_booking_payment_gate_ok(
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
  v_app public.admission_applications%rowtype;
  v_required_amount numeric(12, 2);
  v_verified_total numeric(12, 2);
  v_verified_count integer;
  v_fee_completed boolean;
  v_fee_waived boolean;
begin
  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst;
  if not found then
    return false;
  end if;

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

  -- Require completed fee discussion
  select exists (
    select 1
    from public.admission_fee_discussions fd
    where fd.application_id = p_application_id
      and fd.institution_id = v_inst
      and fd.status = 'COMPLETED'
  ) into v_fee_completed;

  if not v_fee_completed then
    return false;
  end if;

  select coalesce(o.required_booking_amount, 0) into v_required_amount
  from public.admission_program_offerings o
  where o.id = v_app.admission_program_offering_id
    and o.institution_id = v_inst;

  select coalesce(sum(p.amount_received), 0), count(*)
  into v_verified_total, v_verified_count
  from public.admission_booking_payments p
  where p.application_id = p_application_id
    and p.institution_id = v_inst
    and p.verification_status = 'VERIFIED';

  if v_required_amount > 0 then
    return v_verified_count > 0 and v_verified_total >= v_required_amount;
  end if;

  -- Even if offering default required_booking_amount is 0, require at least one VERIFIED booking payment
  return v_verified_count > 0;
end;
$$;

revoke all on function public.admission_application_booking_payment_gate_ok(uuid) from public, anon;
grant execute on function public.admission_application_booking_payment_gate_ok(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Update Confirmation Gate to require completed fee discussion & verified booking payment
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

  -- Documents remain optional and non-blocking; Eligibility remains enforced.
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

  -- Require completed fee discussion and verified booking payment
  if not public.admission_application_booking_payment_gate_ok(p_application_id) then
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


-- ---------------------------------------------------------------------------
-- Update confirm_admission RPC:
-- - Ownership-aware authorization (assigned counsellor + portfolio admins)
-- - Documents optional & non-blocking
-- - Requires completed fee discussion & verified booking payment
-- - Preserves awarding university, seat capacity, letter HTML & Academics handover
-- ---------------------------------------------------------------------------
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

  if not public.admission_application_booking_payment_gate_ok(p_application_id) then
    raise exception 'ADMISSIONS_VALIDATION: completed fee discussion and verified booking payment are required before confirmation';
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
-- Fix PostgreSQL min(uuid) bug in admissions_resolve_destination_campus
-- (pre-existing in 20261101140000; cast to text before min(), then back to uuid)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_resolve_destination_campus(
  p_institution_id uuid,
  p_offering_id uuid,
  p_awarding_university_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_campus uuid;
  v_count integer;
begin
  if p_institution_id is null
     or p_offering_id is null
     or p_awarding_university_id is null then
    return null;
  end if;

  select count(distinct mapping.campus_id)::int, (min(mapping.campus_id::text))::uuid
    into v_count, v_campus
  from public.admission_offering_academic_mappings mapping
  where mapping.institution_id = p_institution_id
    and mapping.admission_program_offering_id = p_offering_id
    and mapping.awarding_university_id = p_awarding_university_id
    and mapping.status = 'ACTIVE'
    and mapping.campus_id is not null;

  if v_count = 1 then
    return v_campus;
  end if;
  return null;
end;
$$;

revoke all on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  to authenticated;
