-- ISSM College OS
-- Admissions Phase 8: Admission Confirmation.
-- Additive only. Stacked on Phase 7.
-- Does NOT create student_profiles, academic enrollment, fees, or communications.
-- Admission Confirmation ≠ Student Creation (Phase 9).

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_confirmation_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_app_user_is_active()
    and public.current_user_has_module('ADMISSIONS')
    and (
      public.is_admissions_module_admin()
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
      )
    );
$$;

revoke all on function public.is_admissions_confirmation_manager() from public, anon;
grant execute on function public.is_admissions_confirmation_manager() to authenticated;

create or replace function public.is_admissions_confirmation_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_confirmation_reader() from public, anon;
grant execute on function public.is_admissions_confirmation_reader() to authenticated;

-- ---------------------------------------------------------------------------
-- Admission number counters
-- ---------------------------------------------------------------------------
create table public.admission_number_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint admission_number_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint admission_number_counters_value_check check (last_value >= 0)
);

comment on table public.admission_number_counters is
  'Concurrency-safe counters for ISSM-ADMNO-{YYYY}-{seq}. Distinct from application/offer numbers.';

alter table public.admission_number_counters enable row level security;
alter table public.admission_number_counters force row level security;
revoke all on table public.admission_number_counters from public, anon, authenticated;

create or replace function public.admissions_next_admission_number(p_institution_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'UTC'))::integer;
  v_next integer;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;

  insert into public.admission_number_counters (
    institution_id, year_label, last_value
  ) values (
    p_institution_id, v_year, 0
  )
  on conflict (institution_id, year_label) do nothing;

  update public.admission_number_counters
  set last_value = last_value + 1,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_next;

  if v_next is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate admission number';
  end if;

  return format('ISSM-ADMNO-%s-%s', v_year, lpad(v_next::text, 6, '0'));
end;
$$;

revoke all on function public.admissions_next_admission_number(uuid)
  from public, anon, authenticated;

comment on function public.admissions_next_admission_number(uuid) is
  'SECURITY DEFINER. Allocates ISSM-ADMNO-{YYYY}-{seq} under row lock. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- Document completeness DB helper (Phase 7 P3 hardening)
-- ---------------------------------------------------------------------------
create or replace function public.admission_application_required_documents_complete(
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
  v_offering_id uuid;
  v_missing integer;
begin
  select admission_program_offering_id into v_offering_id
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst;
  if v_offering_id is null then
    return false;
  end if;

  select count(*) into v_missing
  from public.admission_document_requirements r
  where r.institution_id = v_inst
    and r.admission_program_offering_id = v_offering_id
    and r.status = 'ACTIVE'
    and r.requirement_level = 'REQUIRED'
    and not exists (
      select 1
      from public.admission_application_documents d
      where d.application_id = p_application_id
        and d.institution_id = v_inst
        and d.document_type_id = r.document_type_id
        and d.is_current = true
        and d.document_status = 'VERIFIED'
    );

  return coalesce(v_missing, 0) = 0;
end;
$$;

revoke all on function public.admission_application_required_documents_complete(uuid)
  from public, anon;
grant execute on function public.admission_application_required_documents_complete(uuid)
  to authenticated;

comment on function public.admission_application_required_documents_complete(uuid) is
  'Authoritative required-document VERIFIED check for selection/confirmation gates.';

-- ---------------------------------------------------------------------------
-- admission_confirmations
-- ---------------------------------------------------------------------------
create table public.admission_confirmations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  applicant_id uuid not null references public.admission_applicants (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  selection_decision_id uuid not null
    references public.admission_selection_decisions (id) on delete restrict,
  accepted_offer_id uuid not null references public.admission_offers (id) on delete restrict,
  admission_number text not null,
  status text not null default 'CONFIRMED',
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid not null references public.users (id) on delete restrict,
  confirmation_remarks text,
  outstanding_conditions text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.users (id) on delete restrict,
  cancellation_reason text,
  -- Immutable confirmation snapshot
  snapshot_applicant_name text not null,
  snapshot_application_number text not null,
  snapshot_programme_name text not null,
  snapshot_intake_name text,
  snapshot_cycle_name text,
  snapshot_institution_name text,
  snapshot_offer_number text not null,
  snapshot_offer_version integer not null,
  letter_html text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_confirmations_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_confirmations_applicant_institution_fkey
    foreign key (applicant_id, institution_id)
    references public.admission_applicants (id, institution_id)
    on delete restrict,
  constraint admission_confirmations_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_confirmations_selection_institution_fkey
    foreign key (selection_decision_id, institution_id)
    references public.admission_selection_decisions (id, institution_id)
    on delete restrict,
  constraint admission_confirmations_offer_institution_fkey
    foreign key (accepted_offer_id, institution_id)
    references public.admission_offers (id, institution_id)
    on delete restrict,
  constraint admission_confirmations_status_check check (
    status in ('CONFIRMED', 'CANCELLED')
  ),
  constraint admission_confirmations_number_not_blank check (
    length(btrim(admission_number)) > 0
  ),
  constraint admission_confirmations_cancelled_consistency_check check (
    (
      status = 'CONFIRMED'
      and cancelled_at is null
      and cancelled_by is null
      and cancellation_reason is null
    )
    or (
      status = 'CANCELLED'
      and cancelled_at is not null
      and cancelled_by is not null
      and length(btrim(coalesce(cancellation_reason, ''))) > 0
    )
  )
);

comment on table public.admission_confirmations is
  'Formal admission confirmation after SELECTED + ACCEPTED offer. Not student creation.';

create unique index admission_confirmations_id_institution_uidx
  on public.admission_confirmations (id, institution_id);
create unique index admission_confirmations_number_uidx
  on public.admission_confirmations (institution_id, admission_number);
create unique index admission_confirmations_active_application_uidx
  on public.admission_confirmations (application_id)
  where status = 'CONFIRMED';
create index admission_confirmations_institution_status_idx
  on public.admission_confirmations (institution_id, status, confirmed_at desc);
create index admission_confirmations_offering_confirmed_idx
  on public.admission_confirmations (admission_program_offering_id, status)
  where status = 'CONFIRMED';

create trigger admission_confirmations_set_updated_at
before update on public.admission_confirmations
for each row execute function public.set_updated_at();

create or replace function public.admission_confirmations_protect_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.admission_number is distinct from old.admission_number
       or new.application_id is distinct from old.application_id
       or new.applicant_id is distinct from old.applicant_id
       or new.admission_program_offering_id is distinct from old.admission_program_offering_id
       or new.accepted_offer_id is distinct from old.accepted_offer_id
       or new.selection_decision_id is distinct from old.selection_decision_id
       or new.confirmed_at is distinct from old.confirmed_at
       or new.confirmed_by is distinct from old.confirmed_by
       or new.snapshot_offer_number is distinct from old.snapshot_offer_number
       or new.snapshot_application_number is distinct from old.snapshot_application_number
    then
      raise exception 'ADMISSIONS_VALIDATION: confirmation core fields are immutable';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.admission_confirmations_protect_immutable()
  from public, anon, authenticated;

create trigger admission_confirmations_protect_immutable
before update on public.admission_confirmations
for each row execute function public.admission_confirmations_protect_immutable();

alter table public.admission_confirmations enable row level security;
alter table public.admission_confirmations force row level security;
revoke all on table public.admission_confirmations from public, anon, authenticated;
grant select, insert, update on table public.admission_confirmations to authenticated;

create policy admission_confirmations_select_reader
  on public.admission_confirmations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_reader()
  );

create policy admission_confirmations_insert_manager
  on public.admission_confirmations for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

create policy admission_confirmations_update_manager
  on public.admission_confirmations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_confirmation_events
-- ---------------------------------------------------------------------------
create table public.admission_confirmation_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  confirmation_id uuid not null
    references public.admission_confirmations (id) on delete restrict,
  event_type text not null,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_confirmation_events_confirmation_institution_fkey
    foreign key (confirmation_id, institution_id)
    references public.admission_confirmations (id, institution_id)
    on delete restrict,
  constraint admission_confirmation_events_type_not_blank check (
    length(btrim(event_type)) > 0
  )
);

comment on table public.admission_confirmation_events is
  'Append-only admission confirmation history.';

create index admission_confirmation_events_confirmation_idx
  on public.admission_confirmation_events (confirmation_id, performed_at desc);
create index admission_confirmation_events_institution_idx
  on public.admission_confirmation_events (institution_id, performed_at desc);

alter table public.admission_confirmation_events enable row level security;
alter table public.admission_confirmation_events force row level security;
revoke all on table public.admission_confirmation_events from public, anon, authenticated;
grant select, insert on table public.admission_confirmation_events to authenticated;

create policy admission_confirmation_events_select
  on public.admission_confirmation_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_reader()
  );

create policy admission_confirmation_events_insert
  on public.admission_confirmation_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

-- ---------------------------------------------------------------------------
-- Full confirmation readiness gate (authoritative)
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

  if not public.admission_application_required_documents_complete(p_application_id) then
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
-- Harden Phase 7 selection gate to also require documents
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
  if not found then
    return false;
  end if;
  if v_app.status <> 'SUBMITTED' then
    return false;
  end if;

  if not public.admission_application_required_documents_complete(p_application_id) then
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

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- confirm_admission RPC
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
  v_number text;
  v_offering record;
  v_intake record;
  v_cycle record;
  v_applicant record;
  v_inst_name text;
  v_applicant_name text;
  v_capacity integer;
  v_confirmed integer;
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

  -- Idempotent return of existing active confirmation
  select * into v_existing
  from public.admission_confirmations
  where application_id = p_application_id
    and institution_id = v_inst
    and status = 'CONFIRMED'
  for update;
  if found then
    return v_existing;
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

  -- Lock offering for capacity race safety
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
    selection_decision_id, accepted_offer_id, admission_number, status,
    confirmed_at, confirmed_by, confirmation_remarks, outstanding_conditions,
    snapshot_applicant_name, snapshot_application_number, snapshot_programme_name,
    snapshot_intake_name, snapshot_cycle_name, snapshot_institution_name,
    snapshot_offer_number, snapshot_offer_version, letter_html,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, v_app.applicant_id, v_app.admission_program_offering_id,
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
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.confirm_admission(uuid, text) from public, anon;
grant execute on function public.confirm_admission(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- cancel_admission_confirmation RPC
-- ---------------------------------------------------------------------------
create or replace function public.cancel_admission_confirmation(
  p_confirmation_id uuid,
  p_reason text
)
returns public.admission_confirmations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_confirmations%rowtype;
  v_row public.admission_confirmations%rowtype;
begin
  if not public.is_admissions_confirmation_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: cancellation reason is required';
  end if;

  select * into v_before
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;
  if v_before.status = 'CANCELLED' then
    return v_before;
  end if;
  if v_before.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be cancelled';
  end if;

  update public.admission_confirmations
  set status = 'CANCELLED',
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      cancellation_reason = btrim(p_reason),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_confirmation_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_confirmation_events (
    institution_id, confirmation_id, event_type, reason, performed_by
  ) values (
    v_inst, v_row.id, 'ADMISSION_CANCELLED', btrim(p_reason), auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'ADMISSION_CANCELLED',
    'ADMISSION_CONFIRMATION',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object('id', v_row.id, 'status', v_row.status)
  );

  return v_row;
end;
$$;

revoke all on function public.cancel_admission_confirmation(uuid, text)
  from public, anon;
grant execute on function public.cancel_admission_confirmation(uuid, text)
  to authenticated;
