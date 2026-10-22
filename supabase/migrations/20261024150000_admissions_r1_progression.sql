-- ISSM College OS
-- R1 MET → R2 progression decisions.
-- Version 20261024150000. An earlier draft used 20261024120000, which main
-- already uses for admissions_intake_ignore_archived_leads. This file has not
-- been applied, so the version was moved before the two histories merged.
-- Additive. Does not rewrite MET attempts or programme-assessment scores.
-- A COMPLETED row can only cite a real SUBMITTED PASS; the trigger copies
-- score, percentage, result and submitted_at from that attempt.

-- ---------------------------------------------------------------------------
-- Authorization
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_r1_closer()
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
          and m.role_code in (
            'ADMISSIONS_ADMIN',
            'ADMISSIONS_MANAGER',
            'APPLICATION_REVIEWER'
          )
      )
    );
$$;

revoke all on function public.is_admissions_r1_closer() from public, anon;
grant execute on function public.is_admissions_r1_closer() to authenticated;

comment on function public.is_admissions_r1_closer() is
  'SECURITY DEFINER. Staff who may record Complete R1 after a real MET pass. Counsellors are excluded.';

create or replace function public.is_admissions_r1_admin()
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
          and m.role_code = 'ADMISSIONS_ADMIN'
      )
    );
$$;

revoke all on function public.is_admissions_r1_admin() from public, anon;
grant execute on function public.is_admissions_r1_admin() to authenticated;

comment on function public.is_admissions_r1_admin() is
  'SECURITY DEFINER. Admissions Admin / module admin may mark R1 not required. Managers cannot.';

-- ---------------------------------------------------------------------------
-- Decision (one per application) + append-only events
-- ---------------------------------------------------------------------------
create table public.admission_r1_decisions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  decision text not null,
  basis text not null,
  reason text,
  met_attempt_id uuid,
  assessment_attempt_id uuid,
  evidence_score numeric(10, 2),
  evidence_max_score numeric(10, 2),
  evidence_percentage numeric(6, 2),
  evidence_result text,
  evidence_submitted_at timestamptz,
  decided_by uuid references public.users (id) on delete restrict,
  decided_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint admission_r1_decisions_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_r1_decisions_met_attempt_fkey
    foreign key (met_attempt_id)
    references public.admission_met_attempts (id)
    on delete restrict,
  constraint admission_r1_decisions_assessment_attempt_fkey
    foreign key (assessment_attempt_id)
    references public.admission_assessment_attempts (id)
    on delete restrict,
  constraint admission_r1_decisions_decision_check check (
    decision in ('COMPLETED', 'NOT_REQUIRED')
  ),
  constraint admission_r1_decisions_basis_check check (
    basis in ('MET_PASS', 'LEGACY_ASSESSMENT_PASS', 'ADMIN_WAIVER')
  ),
  constraint admission_r1_decisions_completed_met_check check (
    decision <> 'COMPLETED'
    or basis <> 'MET_PASS'
    or (
      met_attempt_id is not null
      and assessment_attempt_id is null
      and reason is null
      and evidence_result = 'PASS'
      and evidence_score is not null
      and evidence_submitted_at is not null
    )
  ),
  constraint admission_r1_decisions_completed_legacy_check check (
    decision <> 'COMPLETED'
    or basis <> 'LEGACY_ASSESSMENT_PASS'
    or (
      assessment_attempt_id is not null
      and met_attempt_id is null
      and reason is null
      and evidence_result = 'PASS'
      and evidence_score is not null
      and evidence_submitted_at is not null
    )
  ),
  constraint admission_r1_decisions_waiver_check check (
    decision <> 'NOT_REQUIRED'
    or (
      basis = 'ADMIN_WAIVER'
      and length(btrim(coalesce(reason, ''))) >= 10
      and length(btrim(coalesce(reason, ''))) <= 1000
      and met_attempt_id is null
      and assessment_attempt_id is null
      and evidence_score is null
      and evidence_max_score is null
      and evidence_percentage is null
      and evidence_result is null
      and evidence_submitted_at is null
    )
  )
);

comment on table public.admission_r1_decisions is
  'Explicit R1 outcome. COMPLETED copies evidence from a real attempt. NOT_REQUIRED stores a reason and no score.';

create unique index admission_r1_decisions_application_uidx
  on public.admission_r1_decisions (application_id);
create unique index admission_r1_decisions_id_institution_uidx
  on public.admission_r1_decisions (id, institution_id);
create index admission_r1_decisions_institution_idx
  on public.admission_r1_decisions (institution_id, decision);

create table public.admission_r1_decision_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  decision_id uuid not null,
  application_id uuid not null,
  event_type text not null,
  basis text not null,
  reason text,
  met_attempt_id uuid,
  assessment_attempt_id uuid,
  evidence_score numeric(10, 2),
  evidence_max_score numeric(10, 2),
  evidence_percentage numeric(6, 2),
  evidence_result text,
  evidence_submitted_at timestamptz,
  performed_by uuid,
  performed_at timestamptz not null default now(),
  constraint admission_r1_decision_events_decision_fkey
    foreign key (decision_id, institution_id)
    references public.admission_r1_decisions (id, institution_id)
    on delete restrict,
  constraint admission_r1_decision_events_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_r1_decision_events_type_check check (
    event_type in ('COMPLETED', 'NOT_REQUIRED')
  )
);

comment on table public.admission_r1_decision_events is
  'Append-only audit of R1 decisions. Written by trigger, not by the client.';

create index admission_r1_decision_events_application_idx
  on public.admission_r1_decision_events (application_id, performed_at desc);

-- ---------------------------------------------------------------------------
-- BEFORE INSERT: copy evidence from the real attempt. Never trust client scores.
-- ---------------------------------------------------------------------------
create or replace function public.admission_r1_decisions_enforce()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_assessment public.admission_assessment_attempts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: r1 actor';
  end if;

  if exists (
    select 1
    from public.admission_met_attempts a
    where a.application_id = new.application_id
      and a.institution_id = new.institution_id
      and a.status in ('SCHEDULED', 'IN_PROGRESS')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: cancel the active MET link before deciding R1';
  end if;

  new.decided_by := auth.uid();
  new.decided_at := now();

  if new.decision = 'NOT_REQUIRED' then
    if not public.is_admissions_r1_admin() then
      raise exception 'ADMISSIONS_FORBIDDEN: r1 waiver';
    end if;
    if exists (
      select 1
      from public.admission_met_attempts a
      join public.admission_met_tests t on t.id = a.met_test_id
      where a.application_id = new.application_id
        and a.institution_id = new.institution_id
        and a.status = 'SUBMITTED'
        and a.result = 'PASS'
        and a.score is not null
        and a.submitted_at is not null
        and a.percentage is not null
        and a.percentage >= t.pass_mark
    ) then
      raise exception 'ADMISSIONS_VALIDATION: a MET pass is on record; complete R1 instead of waiving it';
    end if;
    new.basis := 'ADMIN_WAIVER';
    new.met_attempt_id := null;
    new.assessment_attempt_id := null;
    new.evidence_score := null;
    new.evidence_max_score := null;
    new.evidence_percentage := null;
    new.evidence_result := null;
    new.evidence_submitted_at := null;
    return new;
  end if;

  if new.decision is distinct from 'COMPLETED' then
    raise exception 'ADMISSIONS_VALIDATION: unsupported R1 decision';
  end if;
  if not public.is_admissions_r1_closer() then
    raise exception 'ADMISSIONS_FORBIDDEN: r1 complete';
  end if;
  if exists (
    select 1
    from public.admission_met_attempts a
    where a.application_id = new.application_id
      and a.institution_id = new.institution_id
      and a.status = 'PENDING_REVIEW'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: MET is awaiting review and has no score';
  end if;

  if new.basis = 'MET_PASS' then
    select * into v_attempt
    from public.admission_met_attempts
    where id = new.met_attempt_id
      and institution_id = new.institution_id
      and application_id = new.application_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence was not found';
    end if;
    select * into v_test
    from public.admission_met_tests
    where id = v_attempt.met_test_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: MET test was not found';
    end if;
    if v_attempt.status is distinct from 'SUBMITTED'
      or v_attempt.result is distinct from 'PASS'
      or v_attempt.score is null
      or v_attempt.percentage is null
      or v_attempt.submitted_at is null
      or v_attempt.percentage < v_test.pass_mark
    then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence is incomplete';
    end if;
    new.assessment_attempt_id := null;
    new.reason := null;
    new.evidence_score := v_attempt.score;
    new.evidence_max_score := v_attempt.max_score;
    new.evidence_percentage := v_attempt.percentage;
    new.evidence_result := 'PASS';
    new.evidence_submitted_at := v_attempt.submitted_at;
    return new;
  end if;

  if new.basis = 'LEGACY_ASSESSMENT_PASS' then
    select * into v_assessment
    from public.admission_assessment_attempts
    where id = new.assessment_attempt_id
      and institution_id = new.institution_id
      and application_id = new.application_id;
    if not found
      or v_assessment.result is distinct from 'PASS'
      or v_assessment.score is null
      or v_assessment.evaluated_at is null
    then
      raise exception 'ADMISSIONS_VALIDATION: assessment pass evidence is incomplete';
    end if;
    new.met_attempt_id := null;
    new.reason := null;
    new.evidence_score := v_assessment.score;
    new.evidence_max_score := v_assessment.maximum_marks;
    new.evidence_percentage := null;
    new.evidence_result := 'PASS';
    new.evidence_submitted_at := v_assessment.evaluated_at;
    return new;
  end if;

  raise exception 'ADMISSIONS_VALIDATION: unsupported R1 basis';
end;
$$;

revoke all on function public.admission_r1_decisions_enforce() from public, anon, authenticated;

create trigger admission_r1_decisions_enforce
before insert on public.admission_r1_decisions
for each row execute function public.admission_r1_decisions_enforce();

create or replace function public.admission_r1_decisions_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admission_r1_decision_events (
    institution_id,
    decision_id,
    application_id,
    event_type,
    basis,
    reason,
    met_attempt_id,
    assessment_attempt_id,
    evidence_score,
    evidence_max_score,
    evidence_percentage,
    evidence_result,
    evidence_submitted_at,
    performed_by,
    performed_at
  ) values (
    new.institution_id,
    new.id,
    new.application_id,
    new.decision,
    new.basis,
    new.reason,
    new.met_attempt_id,
    new.assessment_attempt_id,
    new.evidence_score,
    new.evidence_max_score,
    new.evidence_percentage,
    new.evidence_result,
    new.evidence_submitted_at,
    new.decided_by,
    new.decided_at
  );
  return new;
end;
$$;

revoke all on function public.admission_r1_decisions_audit() from public, anon, authenticated;

create trigger admission_r1_decisions_audit
after insert on public.admission_r1_decisions
for each row execute function public.admission_r1_decisions_audit();

alter table public.admission_r1_decisions enable row level security;
alter table public.admission_r1_decisions force row level security;
alter table public.admission_r1_decision_events enable row level security;
alter table public.admission_r1_decision_events force row level security;

revoke all on table public.admission_r1_decisions from public, anon, authenticated;
revoke all on table public.admission_r1_decision_events from public, anon, authenticated;
grant select, insert on table public.admission_r1_decisions to authenticated;
grant select on table public.admission_r1_decision_events to authenticated;

create policy admission_r1_decisions_select
  on public.admission_r1_decisions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_r1_decisions_insert
  on public.admission_r1_decisions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      (decision = 'COMPLETED' and public.is_admissions_r1_closer())
      or (decision = 'NOT_REQUIRED' and public.is_admissions_r1_admin())
    )
  );

create policy admission_r1_decision_events_select
  on public.admission_r1_decision_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );
