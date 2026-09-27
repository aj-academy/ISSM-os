-- ISSM College OS
-- Admissions Phase 7: Selection Decision + Offer Management.
-- Additive only. Stacked on Phase 6.
-- Does not implement Admission Confirmation, Student creation, Fees, Payments,
-- email/WhatsApp automation, or seat auto-allocation.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_selection_manager()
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

revoke all on function public.is_admissions_selection_manager() from public, anon;
grant execute on function public.is_admissions_selection_manager() to authenticated;

create or replace function public.is_admissions_offer_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_selection_manager();
$$;

revoke all on function public.is_admissions_offer_manager() from public, anon;
grant execute on function public.is_admissions_offer_manager() to authenticated;

create or replace function public.is_admissions_selection_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_selection_reader() from public, anon;
grant execute on function public.is_admissions_selection_reader() to authenticated;

-- ---------------------------------------------------------------------------
-- Offer number counters
-- ---------------------------------------------------------------------------
create table public.admission_offer_number_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint admission_offer_number_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint admission_offer_number_counters_value_check check (last_value >= 0)
);

comment on table public.admission_offer_number_counters is
  'Concurrency-safe counters for ISSM-OFFER-{YYYY}-{seq} allocation.';

alter table public.admission_offer_number_counters enable row level security;
alter table public.admission_offer_number_counters force row level security;
revoke all on table public.admission_offer_number_counters from public, anon, authenticated;

create or replace function public.admissions_next_offer_number(p_institution_id uuid)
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

  insert into public.admission_offer_number_counters (
    institution_id, year_label, last_value
  ) values (
    p_institution_id, v_year, 0
  )
  on conflict (institution_id, year_label) do nothing;

  update public.admission_offer_number_counters
  set last_value = last_value + 1,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_next;

  if v_next is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate offer number';
  end if;

  return format('ISSM-OFFER-%s-%s', v_year, lpad(v_next::text, 6, '0'));
end;
$$;

revoke all on function public.admissions_next_offer_number(uuid)
  from public, anon, authenticated;

comment on function public.admissions_next_offer_number(uuid) is
  'SECURITY DEFINER. Allocates ISSM-OFFER-{YYYY}-{seq} under row lock. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- admission_selection_decisions
-- ---------------------------------------------------------------------------
create table public.admission_selection_decisions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  decision text not null default 'PENDING',
  decision_reason text,
  remarks text,
  interview_recommendation_at_decision text,
  override_interview boolean not null default false,
  decided_by uuid references public.users (id) on delete restrict,
  decided_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_selection_decisions_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_selection_decisions_decision_check check (
    decision in ('PENDING', 'SELECTED', 'WAITLISTED', 'REJECTED', 'HOLD')
  ),
  constraint admission_selection_decisions_revision_check check (revision >= 1),
  constraint admission_selection_decisions_reason_required_check check (
    (
      decision in ('REJECTED', 'HOLD')
      and length(btrim(coalesce(decision_reason, ''))) > 0
    )
    or decision not in ('REJECTED', 'HOLD')
  ),
  constraint admission_selection_decisions_decided_consistency_check check (
    (
      decision = 'PENDING'
      and decided_by is null
      and decided_at is null
    )
    or (
      decision <> 'PENDING'
      and decided_by is not null
      and decided_at is not null
    )
  )
);

comment on table public.admission_selection_decisions is
  'Application selection decision. Separate from interview recommendation and offer. Not ADMITTED.';

create unique index admission_selection_decisions_id_institution_uidx
  on public.admission_selection_decisions (id, institution_id);
create unique index admission_selection_decisions_application_uidx
  on public.admission_selection_decisions (application_id);
create index admission_selection_decisions_institution_decision_idx
  on public.admission_selection_decisions (institution_id, decision);

create trigger admission_selection_decisions_set_updated_at
before update on public.admission_selection_decisions
for each row execute function public.set_updated_at();

alter table public.admission_selection_decisions enable row level security;
alter table public.admission_selection_decisions force row level security;
revoke all on table public.admission_selection_decisions from public, anon, authenticated;
grant select, insert, update on table public.admission_selection_decisions to authenticated;

create policy admission_selection_decisions_select_reader
  on public.admission_selection_decisions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_reader()
  );

create policy admission_selection_decisions_insert_manager
  on public.admission_selection_decisions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_manager()
  );

create policy admission_selection_decisions_update_manager
  on public.admission_selection_decisions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_selection_events
-- ---------------------------------------------------------------------------
create table public.admission_selection_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  selection_decision_id uuid not null
    references public.admission_selection_decisions (id) on delete restrict,
  event_type text not null,
  from_decision text,
  to_decision text,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_selection_events_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_selection_events_decision_institution_fkey
    foreign key (selection_decision_id, institution_id)
    references public.admission_selection_decisions (id, institution_id)
    on delete restrict,
  constraint admission_selection_events_type_not_blank check (length(btrim(event_type)) > 0)
);

comment on table public.admission_selection_events is
  'Append-only selection decision history.';

create index admission_selection_events_application_idx
  on public.admission_selection_events (application_id, performed_at desc);
create index admission_selection_events_institution_idx
  on public.admission_selection_events (institution_id, performed_at desc);

alter table public.admission_selection_events enable row level security;
alter table public.admission_selection_events force row level security;
revoke all on table public.admission_selection_events from public, anon, authenticated;
grant select, insert on table public.admission_selection_events to authenticated;

create policy admission_selection_events_select
  on public.admission_selection_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_reader()
  );

create policy admission_selection_events_insert
  on public.admission_selection_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_offers
-- ---------------------------------------------------------------------------
create table public.admission_offers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  selection_decision_id uuid not null
    references public.admission_selection_decisions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  offer_number text not null,
  version integer not null default 1,
  status text not null default 'DRAFT',
  issued_at timestamptz,
  valid_until timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  expired_at timestamptz,
  withdrawn_at timestamptz,
  issued_by uuid references public.users (id) on delete restrict,
  accepted_by uuid references public.users (id) on delete restrict,
  declined_by uuid references public.users (id) on delete restrict,
  withdrawn_by uuid references public.users (id) on delete restrict,
  conditions_text text,
  instructions_text text,
  decline_reason text,
  withdrawal_reason text,
  -- Immutable snapshot for issued offer letter reproducibility
  snapshot_applicant_name text,
  snapshot_application_number text,
  snapshot_programme_name text,
  snapshot_intake_name text,
  snapshot_cycle_name text,
  snapshot_institution_name text,
  letter_html text,
  reissued_from_offer_id uuid references public.admission_offers (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_offers_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_offers_selection_institution_fkey
    foreign key (selection_decision_id, institution_id)
    references public.admission_selection_decisions (id, institution_id)
    on delete restrict,
  constraint admission_offers_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_offers_status_check check (
    status in ('DRAFT', 'ISSUED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN')
  ),
  constraint admission_offers_version_check check (version >= 1),
  constraint admission_offers_number_not_blank check (length(btrim(offer_number)) > 0),
  constraint admission_offers_issued_consistency_check check (
    (
      status = 'DRAFT'
      and issued_at is null
      and issued_by is null
    )
    or (
      status <> 'DRAFT'
      and issued_at is not null
      and issued_by is not null
      and valid_until is not null
    )
  )
);

comment on table public.admission_offers is
  'Admission offers for SELECTED applications. Acceptance is not student creation.';

create unique index admission_offers_id_institution_uidx
  on public.admission_offers (id, institution_id);
create unique index admission_offers_number_uidx
  on public.admission_offers (institution_id, offer_number);
create unique index admission_offers_active_uidx
  on public.admission_offers (application_id)
  where status in ('DRAFT', 'ISSUED');
create index admission_offers_institution_status_idx
  on public.admission_offers (institution_id, status, valid_until);
create index admission_offers_application_idx
  on public.admission_offers (application_id, version desc);

create trigger admission_offers_set_updated_at
before update on public.admission_offers
for each row execute function public.set_updated_at();

-- Prevent mutating immutable offer number after insert
create or replace function public.admission_offers_protect_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.offer_number is distinct from old.offer_number then
    raise exception 'ADMISSIONS_VALIDATION: offer number is immutable';
  end if;
  return new;
end;
$$;

revoke all on function public.admission_offers_protect_number() from public, anon, authenticated;

create trigger admission_offers_protect_number
before update on public.admission_offers
for each row execute function public.admission_offers_protect_number();

alter table public.admission_offers enable row level security;
alter table public.admission_offers force row level security;
revoke all on table public.admission_offers from public, anon, authenticated;
grant select, insert, update on table public.admission_offers to authenticated;

create policy admission_offers_select_reader
  on public.admission_offers for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_reader()
  );

create policy admission_offers_insert_manager
  on public.admission_offers for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_offer_manager()
  );

create policy admission_offers_update_manager
  on public.admission_offers for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_offer_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_offer_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_offer_events
-- ---------------------------------------------------------------------------
create table public.admission_offer_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  offer_id uuid not null references public.admission_offers (id) on delete restrict,
  event_type text not null,
  from_status text,
  to_status text,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_offer_events_offer_institution_fkey
    foreign key (offer_id, institution_id)
    references public.admission_offers (id, institution_id)
    on delete restrict,
  constraint admission_offer_events_type_not_blank check (length(btrim(event_type)) > 0)
);

comment on table public.admission_offer_events is
  'Append-only offer lifecycle history.';

create index admission_offer_events_offer_idx
  on public.admission_offer_events (offer_id, performed_at desc);
create index admission_offer_events_institution_idx
  on public.admission_offer_events (institution_id, performed_at desc);

alter table public.admission_offer_events enable row level security;
alter table public.admission_offer_events force row level security;
revoke all on table public.admission_offer_events from public, anon, authenticated;
grant select, insert on table public.admission_offer_events to authenticated;

create policy admission_offer_events_select
  on public.admission_offer_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_selection_reader()
  );

create policy admission_offer_events_insert
  on public.admission_offer_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_offer_manager()
  );

-- ---------------------------------------------------------------------------
-- Selection readiness helper (SQL)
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
-- make_admission_selection_decision RPC
-- ---------------------------------------------------------------------------
create or replace function public.make_admission_selection_decision(
  p_application_id uuid,
  p_decision text,
  p_decision_reason text,
  p_remarks text
)
returns public.admission_selection_decisions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_before public.admission_selection_decisions%rowtype;
  v_row public.admission_selection_decisions%rowtype;
  v_interview_rec text;
  v_override boolean := false;
  v_from text;
  v_exists boolean := false;
begin
  if not public.is_admissions_selection_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_decision not in ('SELECTED', 'WAITLISTED', 'REJECTED', 'HOLD') then
    raise exception 'ADMISSIONS_VALIDATION: invalid selection decision';
  end if;
  if p_decision in ('REJECTED', 'HOLD')
     and length(btrim(coalesce(p_decision_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: reason is required for %', p_decision;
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
    raise exception 'ADMISSIONS_VALIDATION: cancelled applications cannot be decided';
  end if;
  if v_app.status <> 'SUBMITTED' then
    raise exception 'ADMISSIONS_VALIDATION: only submitted applications can be decided';
  end if;

  select * into v_before
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;
  v_exists := found;

  if v_exists then
    if exists (
      select 1 from public.admission_offers o
      where o.application_id = p_application_id
        and o.institution_id = v_inst
        and o.status = 'ACCEPTED'
    ) then
      raise exception 'ADMISSIONS_VALIDATION: selection cannot change after offer acceptance';
    end if;

    if v_before.decision = p_decision then
      return v_before;
    end if;
    if v_before.decision = 'SELECTED' and p_decision <> 'SELECTED' then
      if exists (
        select 1 from public.admission_offers o
        where o.application_id = p_application_id
          and o.institution_id = v_inst
          and o.status in ('DRAFT', 'ISSUED')
      ) then
        raise exception 'ADMISSIONS_VALIDATION: withdraw or resolve active offer before changing selection';
      end if;
    end if;
  end if;

  if p_decision = 'SELECTED'
     and not public.admission_application_selection_gate_ok(p_application_id) then
    raise exception 'ADMISSIONS_VALIDATION: application is not ready for selection';
  end if;

  select i.final_recommendation into v_interview_rec
  from public.admission_interviews i
  join public.admission_interview_rounds r
    on r.id = i.interview_round_id
   and r.institution_id = i.institution_id
  where i.application_id = p_application_id
    and i.institution_id = v_inst
    and i.status = 'COMPLETED'
  order by r.round_order desc, i.attempt_number desc
  limit 1;

  if p_decision = 'SELECTED'
     and v_interview_rec = 'NOT_RECOMMENDED'
     and length(btrim(coalesce(p_remarks, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: remarks required when selecting against NOT_RECOMMENDED interview';
  end if;
  if p_decision = 'SELECTED' and v_interview_rec = 'NOT_RECOMMENDED' then
    v_override := true;
  end if;
  if p_decision = 'REJECTED'
     and v_interview_rec = 'RECOMMENDED'
     and length(btrim(coalesce(p_remarks, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: remarks required when rejecting against RECOMMENDED interview';
  end if;
  if p_decision = 'REJECTED' and v_interview_rec = 'RECOMMENDED' then
    v_override := true;
  end if;

  if not v_exists then
    insert into public.admission_selection_decisions (
      institution_id, application_id, decision, decision_reason, remarks,
      interview_recommendation_at_decision, override_interview,
      decided_by, decided_at, revision, created_by, updated_by
    ) values (
      v_inst, p_application_id, p_decision,
      nullif(btrim(coalesce(p_decision_reason, '')), ''),
      nullif(btrim(coalesce(p_remarks, '')), ''),
      v_interview_rec, v_override,
      auth.uid(), now(), 1, auth.uid(), auth.uid()
    )
    returning * into v_row;
    v_from := 'PENDING';
  else
    v_from := v_before.decision;
    update public.admission_selection_decisions
    set decision = p_decision,
        decision_reason = nullif(btrim(coalesce(p_decision_reason, '')), ''),
        remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
        interview_recommendation_at_decision = v_interview_rec,
        override_interview = v_override,
        decided_by = auth.uid(),
        decided_at = now(),
        revision = v_before.revision + 1,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  end if;

  insert into public.admission_selection_events (
    institution_id, application_id, selection_decision_id,
    event_type, from_decision, to_decision, reason, remarks, performed_by
  ) values (
    v_inst, p_application_id, v_row.id,
    case when v_override then 'SELECTION_OVERRIDE' else 'SELECTION_DECIDED' end,
    v_from, p_decision,
    nullif(btrim(coalesce(p_decision_reason, '')), ''),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    case when v_override then 'SELECTION_OVERRIDE' else 'SELECTION_DECIDED' end,
    'ADMISSION_SELECTION_DECISION',
    v_row.id,
    case when v_exists
      then jsonb_build_object('id', v_before.id, 'decision', v_from)
      else null end,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'decision', v_row.decision,
      'override_interview', v_row.override_interview,
      'revision', v_row.revision
    )
  );

  return v_row;
end;
$$;

revoke all on function public.make_admission_selection_decision(uuid, text, text, text)
  from public, anon;
grant execute on function public.make_admission_selection_decision(uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- create_admission_offer RPC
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
    admission_program_offering_id, offer_number, version, status,
    valid_until, conditions_text, instructions_text,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, v_sel.id,
    v_app.admission_program_offering_id, v_number, v_version, 'DRAFT',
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
-- issue_admission_offer RPC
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
  v_inst_name text;
  v_applicant_name text;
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
    return v_before; -- idempotent
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT offers can be issued';
  end if;
  if v_before.valid_until is null or v_before.valid_until <= now() then
    raise exception 'ADMISSIONS_VALIDATION: offer validity must be in the future';
  end if;

  select a.application_number, a.admission_program_offering_id,
         ap.first_name, ap.middle_name, ap.last_name
  into v_app
  from public.admission_applications a
  join public.admission_applicants ap
    on ap.id = a.applicant_id
   and ap.institution_id = a.institution_id
  where a.id = v_before.application_id
    and a.institution_id = v_inst;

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

  select name into v_inst_name
  from public.institutions
  where id = v_inst;

  v_applicant_name := btrim(concat_ws(' ',
    v_app.first_name,
    nullif(v_app.middle_name, ''),
    v_app.last_name
  ));

  update public.admission_offers
  set status = 'ISSUED',
      issued_at = now(),
      issued_by = auth.uid(),
      snapshot_applicant_name = v_applicant_name,
      snapshot_application_number = v_app.application_number,
      snapshot_programme_name = v_offering.name,
      snapshot_intake_name = v_intake.name,
      snapshot_cycle_name = v_cycle.name,
      snapshot_institution_name = v_inst_name,
      letter_html = nullif(btrim(coalesce(p_letter_html, '')), ''),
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
-- Helper: expire offer if past validity
-- ---------------------------------------------------------------------------
create or replace function public.admission_offer_apply_logical_expiry(p_offer_id uuid)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_offers%rowtype;
begin
  if not public.is_admissions_selection_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_row
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;

  if v_row.status = 'ISSUED'
     and v_row.valid_until is not null
     and v_row.valid_until < now() then
    update public.admission_offers
    set status = 'EXPIRED',
        expired_at = coalesce(expired_at, now()),
        updated_by = auth.uid(),
        updated_at = now()
    where id = p_offer_id
      and institution_id = v_inst
    returning * into v_row;

    insert into public.admission_offer_events (
      institution_id, offer_id, event_type, from_status, to_status, performed_by
    ) values (
      v_inst, v_row.id, 'OFFER_EXPIRED', 'ISSUED', 'EXPIRED', auth.uid()
    );
  end if;

  return v_row;
end;
$$;

revoke all on function public.admission_offer_apply_logical_expiry(uuid)
  from public, anon;
grant execute on function public.admission_offer_apply_logical_expiry(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- accept / decline / withdraw / reissue
-- ---------------------------------------------------------------------------
create or replace function public.accept_admission_offer(
  p_offer_id uuid,
  p_remarks text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_offers%rowtype;
begin
  if not public.is_admissions_offer_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  v_row := public.admission_offer_apply_logical_expiry(p_offer_id);
  if v_row.status = 'ACCEPTED' then
    return v_row;
  end if;
  if v_row.status = 'EXPIRED' then
    raise exception 'ADMISSIONS_VALIDATION: expired offers cannot be accepted';
  end if;
  if v_row.status <> 'ISSUED' then
    raise exception 'ADMISSIONS_VALIDATION: only ISSUED offers can be accepted';
  end if;

  update public.admission_offers
  set status = 'ACCEPTED',
      accepted_at = now(),
      accepted_by = auth.uid(),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status,
    remarks, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_ACCEPTED', 'ISSUED', 'ACCEPTED',
    nullif(btrim(coalesce(p_remarks, '')), ''), auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_ACCEPTED',
    'ADMISSION_OFFER',
    v_row.id,
    null,
    jsonb_build_object('id', v_row.id, 'status', v_row.status)
  );

  return v_row;
end;
$$;

revoke all on function public.accept_admission_offer(uuid, text)
  from public, anon;
grant execute on function public.accept_admission_offer(uuid, text)
  to authenticated;

create or replace function public.decline_admission_offer(
  p_offer_id uuid,
  p_reason text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_offers%rowtype;
begin
  if not public.is_admissions_offer_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  v_row := public.admission_offer_apply_logical_expiry(p_offer_id);
  if v_row.status = 'DECLINED' then
    return v_row;
  end if;
  if v_row.status <> 'ISSUED' then
    raise exception 'ADMISSIONS_VALIDATION: only ISSUED offers can be declined';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: decline reason is required';
  end if;

  update public.admission_offers
  set status = 'DECLINED',
      declined_at = now(),
      declined_by = auth.uid(),
      decline_reason = btrim(p_reason),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status,
    reason, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_DECLINED', 'ISSUED', 'DECLINED',
    btrim(p_reason), auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_DECLINED',
    'ADMISSION_OFFER',
    v_row.id,
    null,
    jsonb_build_object('id', v_row.id, 'status', v_row.status)
  );

  return v_row;
end;
$$;

revoke all on function public.decline_admission_offer(uuid, text)
  from public, anon;
grant execute on function public.decline_admission_offer(uuid, text)
  to authenticated;

create or replace function public.withdraw_admission_offer(
  p_offer_id uuid,
  p_reason text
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
  if v_before.status = 'WITHDRAWN' then
    return v_before;
  end if;
  if v_before.status not in ('DRAFT', 'ISSUED') then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT or ISSUED offers can be withdrawn';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: withdrawal reason is required';
  end if;

  update public.admission_offers
  set status = 'WITHDRAWN',
      withdrawn_at = now(),
      withdrawn_by = auth.uid(),
      withdrawal_reason = btrim(p_reason),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status,
    reason, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_WITHDRAWN', v_before.status, 'WITHDRAWN',
    btrim(p_reason), auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_WITHDRAWN',
    'ADMISSION_OFFER',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object('id', v_row.id, 'status', v_row.status)
  );

  return v_row;
end;
$$;

revoke all on function public.withdraw_admission_offer(uuid, text)
  from public, anon;
grant execute on function public.withdraw_admission_offer(uuid, text)
  to authenticated;

create or replace function public.reissue_admission_offer(
  p_offer_id uuid,
  p_valid_until timestamptz,
  p_conditions_text text,
  p_instructions_text text,
  p_reason text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_old public.admission_offers%rowtype;
  v_new public.admission_offers%rowtype;
  v_number text;
  v_version integer;
begin
  if not public.is_admissions_offer_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: reissue reason is required';
  end if;

  select * into v_old
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;
  if v_old.status not in ('ISSUED', 'EXPIRED', 'DECLINED', 'WITHDRAWN') then
    raise exception 'ADMISSIONS_VALIDATION: offer cannot be reissued from %', v_old.status;
  end if;
  if v_old.status = 'ACCEPTED' then
    raise exception 'ADMISSIONS_VALIDATION: accepted offers cannot be reissued';
  end if;

  -- Withdraw active ISSUED before creating new version
  if v_old.status = 'ISSUED' then
    update public.admission_offers
    set status = 'WITHDRAWN',
        withdrawn_at = now(),
        withdrawn_by = auth.uid(),
        withdrawal_reason = btrim(p_reason),
        updated_by = auth.uid(),
        updated_at = now()
    where id = p_offer_id
      and institution_id = v_inst
    returning * into v_old;

    insert into public.admission_offer_events (
      institution_id, offer_id, event_type, from_status, to_status,
      reason, performed_by
    ) values (
      v_inst, v_old.id, 'OFFER_WITHDRAWN', 'ISSUED', 'WITHDRAWN',
      btrim(p_reason), auth.uid()
    );
  end if;

  if exists (
    select 1 from public.admission_offers o
    where o.application_id = v_old.application_id
      and o.institution_id = v_inst
      and o.status in ('DRAFT', 'ISSUED')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: an active offer already exists';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.admission_offers
  where application_id = v_old.application_id
    and institution_id = v_inst;

  v_number := public.admissions_next_offer_number(v_inst);

  insert into public.admission_offers (
    institution_id, application_id, selection_decision_id,
    admission_program_offering_id, offer_number, version, status,
    valid_until,
    conditions_text,
    instructions_text,
    reissued_from_offer_id,
    created_by, updated_by
  ) values (
    v_inst, v_old.application_id, v_old.selection_decision_id,
    v_old.admission_program_offering_id, v_number, v_version, 'DRAFT',
    p_valid_until,
    coalesce(nullif(btrim(coalesce(p_conditions_text, '')), ''), v_old.conditions_text),
    coalesce(nullif(btrim(coalesce(p_instructions_text, '')), ''), v_old.instructions_text),
    v_old.id,
    auth.uid(), auth.uid()
  )
  returning * into v_new;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status,
    reason, remarks, performed_by
  ) values (
    v_inst, v_new.id, 'OFFER_REISSUED', null, 'DRAFT',
    btrim(p_reason),
    format('Reissued from %s', v_old.offer_number),
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_REISSUED',
    'ADMISSION_OFFER',
    v_new.id,
    jsonb_build_object('from_offer_id', v_old.id, 'from_offer_number', v_old.offer_number),
    jsonb_build_object(
      'id', v_new.id,
      'offer_number', v_new.offer_number,
      'version', v_new.version,
      'status', v_new.status
    )
  );

  return v_new;
end;
$$;

revoke all on function public.reissue_admission_offer(uuid, timestamptz, text, text, text)
  from public, anon;
grant execute on function public.reissue_admission_offer(uuid, timestamptz, text, text, text)
  to authenticated;
