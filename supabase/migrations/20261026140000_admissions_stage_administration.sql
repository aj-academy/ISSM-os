-- ISSM College OS
-- Administrative stage exceptions for the admissions journey.
-- Additive. Does not alter R1 decisions, assessment scores, interview
-- evaluations, fee records, offers, confirmations, or handover rows.
-- A row records a waive or reopen. It is not evidence that the business
-- event happened.

-- ---------------------------------------------------------------------------
-- Authorization: Admissions Head, Admissions Admin, Super Admin.
-- Managers, counsellors, and reviewers are excluded.
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_stage_admin()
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

revoke all on function public.is_admissions_stage_admin() from public, anon;
grant execute on function public.is_admissions_stage_admin() to authenticated;

comment on function public.is_admissions_stage_admin() is
  'SECURITY DEFINER. Admissions Head, Admissions Admin, or Super Admin may record a stage exception.';

-- ---------------------------------------------------------------------------
-- Append-only exception events. No update or delete grant.
-- ---------------------------------------------------------------------------
create table public.admission_journey_stage_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  stage_id text not null,
  action text not null,
  reason text not null,
  actor_role text not null,
  performed_by uuid not null references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_journey_stage_events_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_journey_stage_events_stage_check check (
    stage_id in ('ROUND_2_INTERVIEW', 'ROUND_3_COUNSELLING', 'ROUND_4_FEES')
  ),
  constraint admission_journey_stage_events_action_check check (
    action in ('WAIVE', 'REOPEN')
  ),
  constraint admission_journey_stage_events_reason_check check (
    char_length(btrim(reason)) between 10 and 1000
  )
);

comment on table public.admission_journey_stage_events is
  'Immutable administrative waive/reopen events. Not assessment, payment, offer, confirmation, or enrolment evidence.';

create index admission_journey_stage_events_application_idx
  on public.admission_journey_stage_events (application_id, stage_id, performed_at desc);

create or replace function public.admission_journey_stage_events_enforce()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_latest text;
  v_role text;
  v_interview_completed boolean;
  v_interview_open boolean;
  v_interview_blocked boolean;
  v_required_round boolean;
  v_interview_count integer;
  v_counselling text;
  v_selection text;
  v_fee text;
  v_offer text;
  v_confirmation boolean;
  v_handover boolean;
  v_r1 boolean;
  v_r2_waived boolean;
  v_r3_waived boolean;
begin
  if auth.uid() is null or not public.is_admissions_stage_admin() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have permission to manage this stage';
  end if;

  if new.institution_id is distinct from public.current_app_user_institution_id() then
    raise exception 'ADMISSIONS_FORBIDDEN: institution mismatch';
  end if;

  select a.status
    into v_status
  from public.admission_applications a
  where a.id = new.application_id
    and a.institution_id = new.institution_id
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  if v_status in ('DRAFT', 'CANCELLED') then
    raise exception 'ADMISSIONS_VALIDATION: this application cannot change stage';
  end if;

  select exists (
    select 1 from public.admission_confirmations c
    where c.application_id = new.application_id
      and c.institution_id = new.institution_id
      and c.status = 'CONFIRMED'
  ) into v_confirmation;

  select exists (
    select 1 from public.admission_student_handovers h
    where h.application_id = new.application_id
      and h.institution_id = new.institution_id
      and h.status = 'COMPLETED'
  ) into v_handover;

  if v_confirmation or v_handover then
    raise exception 'ADMISSIONS_VALIDATION: confirmation and handover are closed';
  end if;

  select e.action
    into v_latest
  from public.admission_journey_stage_events e
  where e.application_id = new.application_id
    and e.institution_id = new.institution_id
    and e.stage_id = new.stage_id
  order by e.performed_at desc, e.id desc
  limit 1;

  if new.action = 'WAIVE' and v_latest = 'WAIVE' then
    raise exception 'ADMISSIONS_CONFLICT: this stage is already waived';
  end if;
  if new.action = 'REOPEN' and v_latest is distinct from 'WAIVE' then
    raise exception 'ADMISSIONS_CONFLICT: this stage has no waiver to reopen';
  end if;

  select exists (
    select 1
    from public.admission_r1_decisions d
    where d.application_id = new.application_id
      and d.institution_id = new.institution_id
  ) into v_r1;

  select exists (
    select 1
    from public.admission_journey_stage_events e
    where e.application_id = new.application_id
      and e.stage_id = 'ROUND_2_INTERVIEW'
      and e.action = 'WAIVE'
      and not exists (
        select 1
        from public.admission_journey_stage_events later
        where later.application_id = e.application_id
          and later.stage_id = e.stage_id
          and later.action = 'REOPEN'
          and (later.performed_at, later.id) > (e.performed_at, e.id)
      )
  ) into v_r2_waived;

  select exists (
    select 1
    from public.admission_interview_rounds r
    join public.admission_applications a on a.admission_program_offering_id = r.admission_program_offering_id
      and a.institution_id = r.institution_id
    where a.id = new.application_id
      and r.is_required
      and r.status = 'ACTIVE'
  ) into v_required_round;

  select count(*)::integer into v_interview_count
  from public.admission_interviews i
  where i.application_id = new.application_id
    and i.institution_id = new.institution_id;

  select exists (
    select 1
    from public.admission_interviews i
    where i.application_id = new.application_id
      and i.institution_id = new.institution_id
      and i.status = 'COMPLETED'
  ) into v_interview_completed;

  select exists (
    select 1
    from public.admission_interviews i
    where i.application_id = new.application_id
      and i.institution_id = new.institution_id
      and i.status in ('SCHEDULED', 'IN_PROGRESS')
  ) into v_interview_open;

  select exists (
    select 1
    from public.admission_interviews i
    where i.application_id = new.application_id
      and i.institution_id = new.institution_id
      and i.status in ('NO_SHOW', 'CANCELLED')
  ) into v_interview_blocked;

  select c.status into v_counselling
  from public.admission_counsellor_discussions c
  where c.application_id = new.application_id
    and c.institution_id = new.institution_id
  limit 1;

  select s.decision into v_selection
  from public.admission_selection_decisions s
  where s.application_id = new.application_id
    and s.institution_id = new.institution_id
  limit 1;

  select f.status into v_fee
  from public.admission_fee_discussions f
  where f.application_id = new.application_id
    and f.institution_id = new.institution_id
  limit 1;

  select o.status into v_offer
  from public.admission_offers o
  where o.application_id = new.application_id
    and o.institution_id = new.institution_id
  limit 1;

  select exists (
    select 1
    from public.admission_journey_stage_events e
    where e.application_id = new.application_id
      and e.stage_id = 'ROUND_3_COUNSELLING'
      and e.action = 'WAIVE'
      and not exists (
        select 1
        from public.admission_journey_stage_events later
        where later.application_id = e.application_id
          and later.stage_id = e.stage_id
          and later.action = 'REOPEN'
          and (later.performed_at, later.id) > (e.performed_at, e.id)
      )
  ) into v_r3_waived;

  if new.action = 'WAIVE' then
    if not v_r1 then
      raise exception 'ADMISSIONS_VALIDATION: record the R1 decision before a later stage exception';
    end if;

    if new.stage_id = 'ROUND_3_COUNSELLING' or new.stage_id = 'ROUND_4_FEES' then
      if not (
        v_r2_waived
        or (
          v_required_round
          and not exists (
            select 1
            from public.admission_interview_rounds r
            join public.admission_applications a
              on a.admission_program_offering_id = r.admission_program_offering_id
             and a.institution_id = r.institution_id
            where a.id = new.application_id
              and r.is_required
              and r.status = 'ACTIVE'
              and not exists (
                select 1
                from public.admission_interviews i
                where i.application_id = new.application_id
                  and i.institution_id = new.institution_id
                  and i.interview_round_id = r.id
                  and i.status = 'COMPLETED'
              )
          )
        )
        or (not v_required_round and v_interview_count = 0)
      ) then
        raise exception 'ADMISSIONS_VALIDATION: only the current stage can move forward';
      end if;
    end if;

    if new.stage_id = 'ROUND_4_FEES' then
      if not (v_r3_waived or (v_counselling = 'COMPLETED' and v_selection = 'SELECTED')) then
        raise exception 'ADMISSIONS_VALIDATION: only the current stage can move forward';
      end if;
    end if;

    if new.stage_id = 'ROUND_2_INTERVIEW' then
      if v_interview_completed then
        raise exception 'ADMISSIONS_VALIDATION: a completed interview cannot be replaced';
      end if;
      if v_interview_open then
        raise exception 'ADMISSIONS_VALIDATION: cancel the open interview before waiving R2';
      end if;
      if v_interview_blocked then
        raise exception 'ADMISSIONS_VALIDATION: resolve the interview on its own record';
      end if;
      if v_r2_waived or (not v_required_round and v_interview_count = 0) then
        raise exception 'ADMISSIONS_VALIDATION: only the current stage can move forward';
      end if;
    elsif new.stage_id = 'ROUND_3_COUNSELLING' then
      if v_counselling is not null then
        raise exception 'ADMISSIONS_VALIDATION: counselling stays on its own record';
      end if;
    elsif new.stage_id = 'ROUND_4_FEES' then
      if v_selection is distinct from 'SELECTED' then
        raise exception 'ADMISSIONS_VALIDATION: selection must be SELECTED before waiving fees';
      end if;
      if v_fee is not null then
        raise exception 'ADMISSIONS_VALIDATION: a fee discussion cannot be fabricated or erased';
      end if;
      if v_offer is not null then
        raise exception 'ADMISSIONS_VALIDATION: an offer cannot be skipped or accepted here';
      end if;
    end if;
  end if;

  select case
    when exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = auth.uid()
        and ur.status = 'ACTIVE'
        and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
    ) then 'SUPER_ADMIN'
    when public.is_admissions_module_admin() then 'MODULE_ADMIN'
    else 'ADMISSIONS_ADMIN'
  end
  into v_role;

  new.performed_by := auth.uid();
  new.performed_at := now();
  new.actor_role := v_role;
  new.reason := btrim(new.reason);
  return new;
end;
$$;

revoke all on function public.admission_journey_stage_events_enforce() from public, anon, authenticated;

create trigger admission_journey_stage_events_enforce
before insert on public.admission_journey_stage_events
for each row execute function public.admission_journey_stage_events_enforce();

alter table public.admission_journey_stage_events enable row level security;
alter table public.admission_journey_stage_events force row level security;

revoke all on table public.admission_journey_stage_events from public, anon, authenticated;
grant select, insert on table public.admission_journey_stage_events to authenticated;

create policy admission_journey_stage_events_select
  on public.admission_journey_stage_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_journey_stage_events_insert
  on public.admission_journey_stage_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_stage_admin()
  );

comment on policy admission_journey_stage_events_insert on public.admission_journey_stage_events is
  'Insert only. The enforce trigger locks the application, rejects duplicates, and refuses evidence bypasses.';
