-- ISSM College OS
-- Admissions Phase 6: Interview Management.
-- Additive only. Stacked on Phase 5.
-- Does not implement Selection, Offer, Fees, Student creation, or video platforms.
-- PANEL_MEMBER evaluates assigned interviews only.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_interview_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_interview_reader() from public, anon;
grant execute on function public.is_admissions_interview_reader() to authenticated;

create or replace function public.is_admissions_interview_manager()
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

revoke all on function public.is_admissions_interview_manager() from public, anon;
grant execute on function public.is_admissions_interview_manager() to authenticated;

create or replace function public.is_admissions_interview_scheduler()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_applications_writer();
$$;

revoke all on function public.is_admissions_interview_scheduler() from public, anon;
grant execute on function public.is_admissions_interview_scheduler() to authenticated;

create or replace function public.is_admissions_interview_configurer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_setup_manager();
$$;

revoke all on function public.is_admissions_interview_configurer() from public, anon;
grant execute on function public.is_admissions_interview_configurer() to authenticated;

create or replace function public.is_admissions_panel_member()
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
          and m.role_code = 'PANEL_MEMBER'
      )
    );
$$;

revoke all on function public.is_admissions_panel_member() from public, anon;
grant execute on function public.is_admissions_panel_member() to authenticated;

-- is_assigned_interview_panel_member is created after panel_assignments table.

-- ---------------------------------------------------------------------------
-- admission_interview_rounds
-- ---------------------------------------------------------------------------
create table public.admission_interview_rounds (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  round_order integer not null default 1,
  interview_type text not null default 'PERSONAL',
  is_required boolean not null default true,
  duration_minutes integer not null default 30,
  minimum_panel_size integer not null default 1,
  maximum_attempts integer not null default 2,
  minimum_recommended_score numeric(8, 2),
  instructions text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_interview_rounds_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_interview_rounds_type_check check (
    interview_type in ('PERSONAL', 'FACULTY', 'TECHNICAL', 'MANAGEMENT', 'CUSTOM')
  ),
  constraint admission_interview_rounds_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_interview_rounds_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_interview_rounds_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_interview_rounds_order_check check (round_order >= 1),
  constraint admission_interview_rounds_duration_check check (duration_minutes > 0),
  constraint admission_interview_rounds_panel_size_check check (
    minimum_panel_size >= 1 and minimum_panel_size <= 10
  ),
  constraint admission_interview_rounds_attempts_check check (
    maximum_attempts >= 1 and maximum_attempts <= 10
  ),
  constraint admission_interview_rounds_min_score_check check (
    minimum_recommended_score is null or minimum_recommended_score >= 0
  )
);

comment on table public.admission_interview_rounds is
  'Programme-offering interview rounds. Scorecard maximum is derived from active criteria.';

create unique index admission_interview_rounds_id_institution_uidx
  on public.admission_interview_rounds (id, institution_id);
create unique index admission_interview_rounds_active_offering_order_uidx
  on public.admission_interview_rounds (admission_program_offering_id, round_order)
  where status = 'ACTIVE';
create unique index admission_interview_rounds_active_offering_code_uidx
  on public.admission_interview_rounds (admission_program_offering_id, lower(btrim(code)))
  where status = 'ACTIVE';
create index admission_interview_rounds_offering_idx
  on public.admission_interview_rounds (admission_program_offering_id, round_order);
create index admission_interview_rounds_institution_status_idx
  on public.admission_interview_rounds (institution_id, status);

create trigger admission_interview_rounds_set_updated_at
before update on public.admission_interview_rounds
for each row execute function public.set_updated_at();

alter table public.admission_interview_rounds enable row level security;
alter table public.admission_interview_rounds force row level security;
revoke all on table public.admission_interview_rounds from public, anon, authenticated;
grant select, insert, update on table public.admission_interview_rounds to authenticated;

create policy admission_interview_rounds_select_reader
  on public.admission_interview_rounds for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_reader()
  );

create policy admission_interview_rounds_insert_configurer
  on public.admission_interview_rounds for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  );

create policy admission_interview_rounds_update_configurer
  on public.admission_interview_rounds for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_interview_criteria
-- ---------------------------------------------------------------------------
create table public.admission_interview_criteria (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  interview_round_id uuid not null
    references public.admission_interview_rounds (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  maximum_score numeric(8, 2) not null,
  display_order integer not null default 100,
  is_required boolean not null default true,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_interview_criteria_round_institution_fkey
    foreign key (interview_round_id, institution_id)
    references public.admission_interview_rounds (id, institution_id)
    on delete restrict,
  constraint admission_interview_criteria_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_interview_criteria_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_interview_criteria_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_interview_criteria_max_score_check check (maximum_score > 0),
  constraint admission_interview_criteria_display_order_check check (display_order >= 0)
);

comment on table public.admission_interview_criteria is
  'Scorecard criteria for an interview round. Sum of active maximum_score is round total.';

create unique index admission_interview_criteria_id_institution_uidx
  on public.admission_interview_criteria (id, institution_id);
create unique index admission_interview_criteria_active_round_code_uidx
  on public.admission_interview_criteria (interview_round_id, lower(btrim(code)))
  where status = 'ACTIVE';
create index admission_interview_criteria_round_idx
  on public.admission_interview_criteria (interview_round_id, display_order);

create trigger admission_interview_criteria_set_updated_at
before update on public.admission_interview_criteria
for each row execute function public.set_updated_at();

alter table public.admission_interview_criteria enable row level security;
alter table public.admission_interview_criteria force row level security;
revoke all on table public.admission_interview_criteria from public, anon, authenticated;
grant select, insert, update on table public.admission_interview_criteria to authenticated;

create policy admission_interview_criteria_select_reader
  on public.admission_interview_criteria for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_reader()
  );

create policy admission_interview_criteria_insert_configurer
  on public.admission_interview_criteria for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  );

create policy admission_interview_criteria_update_configurer
  on public.admission_interview_criteria for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_interviews (instances)
-- ---------------------------------------------------------------------------
create table public.admission_interviews (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  interview_round_id uuid not null
    references public.admission_interview_rounds (id) on delete restrict,
  attempt_number integer not null,
  scheduled_at timestamptz not null,
  duration_minutes integer not null,
  mode text not null default 'OFFLINE',
  venue text,
  meeting_link text,
  status text not null default 'SCHEDULED',
  started_at timestamptz,
  completed_at timestamptz,
  final_score numeric(8, 2),
  final_recommendation text,
  remarks text,
  finalized_by uuid references public.users (id) on delete restrict,
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_interviews_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_interviews_round_institution_fkey
    foreign key (interview_round_id, institution_id)
    references public.admission_interview_rounds (id, institution_id)
    on delete restrict,
  constraint admission_interviews_mode_check check (mode in ('OFFLINE', 'ONLINE')),
  constraint admission_interviews_status_check check (
    status in ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW')
  ),
  constraint admission_interviews_recommendation_check check (
    final_recommendation is null
    or final_recommendation in ('RECOMMENDED', 'HOLD', 'NOT_RECOMMENDED')
  ),
  constraint admission_interviews_attempt_check check (attempt_number >= 1),
  constraint admission_interviews_duration_check check (duration_minutes > 0),
  constraint admission_interviews_mode_location_check check (
    (mode = 'OFFLINE' and length(btrim(coalesce(venue, ''))) > 0)
    or (mode = 'ONLINE' and length(btrim(coalesce(meeting_link, ''))) > 0)
  ),
  constraint admission_interviews_final_consistency_check check (
    (
      status = 'COMPLETED'
      and final_score is not null
      and final_recommendation is not null
      and finalized_by is not null
      and finalized_at is not null
      and completed_at is not null
    )
    or (status is distinct from 'COMPLETED')
  )
);

comment on table public.admission_interviews is
  'Scheduled interview instances. Recommendation is not a final admissions decision.';

create unique index admission_interviews_id_institution_uidx
  on public.admission_interviews (id, institution_id);
create unique index admission_interviews_attempt_uidx
  on public.admission_interviews (application_id, interview_round_id, attempt_number);
create unique index admission_interviews_active_uidx
  on public.admission_interviews (application_id, interview_round_id)
  where status in ('SCHEDULED', 'IN_PROGRESS');
create index admission_interviews_application_idx
  on public.admission_interviews (application_id, status);
create index admission_interviews_institution_schedule_idx
  on public.admission_interviews (institution_id, scheduled_at, status);

create trigger admission_interviews_set_updated_at
before update on public.admission_interviews
for each row execute function public.set_updated_at();

alter table public.admission_interviews enable row level security;
alter table public.admission_interviews force row level security;
revoke all on table public.admission_interviews from public, anon, authenticated;
grant select, insert, update on table public.admission_interviews to authenticated;

create policy admission_interviews_select_staff
  on public.admission_interviews for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
      or public.is_admissions_module_admin()
    )
  );

create policy admission_interviews_insert_scheduler
  on public.admission_interviews for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_interview_scheduler()
  );

create policy admission_interviews_update_ops
  on public.admission_interviews for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
    )
  );

-- ---------------------------------------------------------------------------
-- admission_interview_panel_assignments
-- ---------------------------------------------------------------------------
create table public.admission_interview_panel_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  interview_id uuid not null references public.admission_interviews (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  staff_membership_id uuid not null
    references public.admissions_staff_memberships (id) on delete restrict,
  status text not null default 'ACTIVE',
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_interview_panel_assignments_interview_institution_fkey
    foreign key (interview_id, institution_id)
    references public.admission_interviews (id, institution_id)
    on delete restrict,
  constraint admission_interview_panel_assignments_status_check check (
    status in ('ACTIVE', 'REMOVED')
  )
);

comment on table public.admission_interview_panel_assignments is
  'Panel member assignments for interview instances. Uses existing Admissions staff.';

create unique index admission_interview_panel_assignments_id_institution_uidx
  on public.admission_interview_panel_assignments (id, institution_id);
create unique index admission_interview_panel_assignments_active_uidx
  on public.admission_interview_panel_assignments (interview_id, user_id)
  where status = 'ACTIVE';
create index admission_interview_panel_assignments_user_idx
  on public.admission_interview_panel_assignments (user_id, status);

create trigger admission_interview_panel_assignments_set_updated_at
before update on public.admission_interview_panel_assignments
for each row execute function public.set_updated_at();

alter table public.admission_interview_panel_assignments enable row level security;
alter table public.admission_interview_panel_assignments force row level security;
revoke all on table public.admission_interview_panel_assignments from public, anon, authenticated;
grant select, insert, update on table public.admission_interview_panel_assignments to authenticated;

create policy admission_interview_panel_assignments_select
  on public.admission_interview_panel_assignments for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
      or user_id = auth.uid()
    )
  );

create policy admission_interview_panel_assignments_insert_manager
  on public.admission_interview_panel_assignments for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
    )
  );

create policy admission_interview_panel_assignments_update_manager
  on public.admission_interview_panel_assignments for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
    )
  );

create or replace function public.is_assigned_interview_panel_member(p_interview_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_interview_panel_assignments a
    where a.interview_id = p_interview_id
      and a.institution_id = public.current_app_user_institution_id()
      and a.user_id = auth.uid()
      and a.status = 'ACTIVE'
  );
$$;

revoke all on function public.is_assigned_interview_panel_member(uuid) from public, anon;
grant execute on function public.is_assigned_interview_panel_member(uuid) to authenticated;

drop policy if exists admission_interviews_select_staff on public.admission_interviews;
create policy admission_interviews_select_staff
  on public.admission_interviews for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
      or public.is_assigned_interview_panel_member(id)
    )
  );

-- ---------------------------------------------------------------------------
-- admission_interview_evaluations
-- ---------------------------------------------------------------------------
create table public.admission_interview_evaluations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  interview_id uuid not null references public.admission_interviews (id) on delete restrict,
  panel_assignment_id uuid not null
    references public.admission_interview_panel_assignments (id) on delete restrict,
  evaluator_user_id uuid not null references public.users (id) on delete restrict,
  status text not null default 'DRAFT',
  total_score numeric(8, 2),
  recommendation text,
  remarks text,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_interview_evaluations_interview_institution_fkey
    foreign key (interview_id, institution_id)
    references public.admission_interviews (id, institution_id)
    on delete restrict,
  constraint admission_interview_evaluations_assignment_institution_fkey
    foreign key (panel_assignment_id, institution_id)
    references public.admission_interview_panel_assignments (id, institution_id)
    on delete restrict,
  constraint admission_interview_evaluations_status_check check (
    status in ('DRAFT', 'SUBMITTED')
  ),
  constraint admission_interview_evaluations_recommendation_check check (
    recommendation is null
    or recommendation in ('RECOMMEND', 'HOLD', 'NOT_RECOMMEND')
  ),
  constraint admission_interview_evaluations_submitted_consistency_check check (
    (
      status = 'SUBMITTED'
      and submitted_at is not null
      and recommendation is not null
      and total_score is not null
    )
    or (status = 'DRAFT')
  )
);

comment on table public.admission_interview_evaluations is
  'Per-panel-member interview evaluations. Submitted evaluations are immutable without reopen.';

create unique index admission_interview_evaluations_id_institution_uidx
  on public.admission_interview_evaluations (id, institution_id);
create unique index admission_interview_evaluations_assignment_uidx
  on public.admission_interview_evaluations (panel_assignment_id);
create index admission_interview_evaluations_interview_idx
  on public.admission_interview_evaluations (interview_id, status);

create trigger admission_interview_evaluations_set_updated_at
before update on public.admission_interview_evaluations
for each row execute function public.set_updated_at();

alter table public.admission_interview_evaluations enable row level security;
alter table public.admission_interview_evaluations force row level security;
revoke all on table public.admission_interview_evaluations from public, anon, authenticated;
grant select, insert, update on table public.admission_interview_evaluations to authenticated;

create policy admission_interview_evaluations_select
  on public.admission_interview_evaluations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or evaluator_user_id = auth.uid()
    )
  );

create policy admission_interview_evaluations_insert_own
  on public.admission_interview_evaluations for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and evaluator_user_id = auth.uid()
    and public.is_assigned_interview_panel_member(interview_id)
  );

create policy admission_interview_evaluations_update_ops
  on public.admission_interview_evaluations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or (
        evaluator_user_id = auth.uid()
        and public.is_assigned_interview_panel_member(interview_id)
      )
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or (
        evaluator_user_id = auth.uid()
        and public.is_assigned_interview_panel_member(interview_id)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- admission_interview_evaluation_scores
-- ---------------------------------------------------------------------------
create table public.admission_interview_evaluation_scores (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  evaluation_id uuid not null
    references public.admission_interview_evaluations (id) on delete restrict,
  criterion_id uuid not null
    references public.admission_interview_criteria (id) on delete restrict,
  score numeric(8, 2) not null,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_interview_evaluation_scores_eval_institution_fkey
    foreign key (evaluation_id, institution_id)
    references public.admission_interview_evaluations (id, institution_id)
    on delete restrict,
  constraint admission_interview_evaluation_scores_criterion_institution_fkey
    foreign key (criterion_id, institution_id)
    references public.admission_interview_criteria (id, institution_id)
    on delete restrict,
  constraint admission_interview_evaluation_scores_score_nonneg_check check (score >= 0)
);

comment on table public.admission_interview_evaluation_scores is
  'Per-criterion scores for a panel evaluation. Bounds enforced against criterion maximum.';

create unique index admission_interview_evaluation_scores_id_institution_uidx
  on public.admission_interview_evaluation_scores (id, institution_id);
create unique index admission_interview_evaluation_scores_unique_uidx
  on public.admission_interview_evaluation_scores (evaluation_id, criterion_id);

create trigger admission_interview_evaluation_scores_set_updated_at
before update on public.admission_interview_evaluation_scores
for each row execute function public.set_updated_at();

create or replace function public.admission_interview_evaluation_scores_assert_bounds()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max numeric(8, 2);
begin
  select maximum_score into v_max
  from public.admission_interview_criteria
  where id = new.criterion_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: interview criterion was not found';
  end if;
  if new.score > v_max then
    raise exception 'ADMISSIONS_VALIDATION: score cannot exceed criterion maximum (%)', v_max;
  end if;
  return new;
end;
$$;

revoke all on function public.admission_interview_evaluation_scores_assert_bounds()
  from public, anon, authenticated;

create trigger admission_interview_evaluation_scores_assert_bounds
before insert or update of score, criterion_id
on public.admission_interview_evaluation_scores
for each row execute function public.admission_interview_evaluation_scores_assert_bounds();

alter table public.admission_interview_evaluation_scores enable row level security;
alter table public.admission_interview_evaluation_scores force row level security;
revoke all on table public.admission_interview_evaluation_scores from public, anon, authenticated;
grant select, insert, update on table public.admission_interview_evaluation_scores to authenticated;

create policy admission_interview_evaluation_scores_select
  on public.admission_interview_evaluation_scores for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interview_evaluations e
      where e.id = evaluation_id
        and e.institution_id = institution_id
        and (
          public.is_admissions_interview_manager()
          or e.evaluator_user_id = auth.uid()
        )
    )
  );

create policy admission_interview_evaluation_scores_write
  on public.admission_interview_evaluation_scores for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interview_evaluations e
      where e.id = evaluation_id
        and e.institution_id = institution_id
        and e.status = 'DRAFT'
        and (
          public.is_admissions_interview_manager()
          or e.evaluator_user_id = auth.uid()
        )
    )
  );

create policy admission_interview_evaluation_scores_update
  on public.admission_interview_evaluation_scores for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interview_evaluations e
      where e.id = evaluation_id
        and e.institution_id = institution_id
        and e.status = 'DRAFT'
        and (
          public.is_admissions_interview_manager()
          or e.evaluator_user_id = auth.uid()
        )
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interview_evaluations e
      where e.id = evaluation_id
        and e.institution_id = institution_id
        and e.status = 'DRAFT'
        and (
          public.is_admissions_interview_manager()
          or e.evaluator_user_id = auth.uid()
        )
    )
  );

-- ---------------------------------------------------------------------------
-- admission_interview_events
-- ---------------------------------------------------------------------------
create table public.admission_interview_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  interview_id uuid not null references public.admission_interviews (id) on delete restrict,
  event_type text not null,
  from_status text,
  to_status text,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_interview_events_interview_institution_fkey
    foreign key (interview_id, institution_id)
    references public.admission_interviews (id, institution_id)
    on delete restrict,
  constraint admission_interview_events_type_not_blank check (length(btrim(event_type)) > 0)
);

comment on table public.admission_interview_events is
  'Append-only interview lifecycle history.';

create index admission_interview_events_interview_idx
  on public.admission_interview_events (interview_id, performed_at desc);
create index admission_interview_events_institution_idx
  on public.admission_interview_events (institution_id, performed_at desc);

alter table public.admission_interview_events enable row level security;
alter table public.admission_interview_events force row level security;
revoke all on table public.admission_interview_events from public, anon, authenticated;
grant select, insert on table public.admission_interview_events to authenticated;

create policy admission_interview_events_select
  on public.admission_interview_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
      or public.is_assigned_interview_panel_member(interview_id)
    )
  );

create policy admission_interview_events_insert
  on public.admission_interview_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_interview_manager()
      or public.is_admissions_interview_scheduler()
      or public.is_assigned_interview_panel_member(interview_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Schedule interview RPC (gates + attempt numbering + panel seed optional)
-- ---------------------------------------------------------------------------
create or replace function public.schedule_admission_interview(
  p_application_id uuid,
  p_interview_round_id uuid,
  p_scheduled_at timestamptz,
  p_mode text,
  p_venue text,
  p_meeting_link text,
  p_duration_minutes integer,
  p_panel_user_ids uuid[]
)
returns public.admission_interviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_round public.admission_interview_rounds%rowtype;
  v_review public.admission_eligibility_reviews%rowtype;
  v_map record;
  v_latest_result text;
  v_prior public.admission_interviews%rowtype;
  v_next integer;
  v_row public.admission_interviews%rowtype;
  v_user uuid;
  v_membership public.admissions_staff_memberships%rowtype;
  v_panel_count integer := 0;
begin
  if not public.is_admissions_interview_scheduler() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_mode not in ('OFFLINE', 'ONLINE') then
    raise exception 'ADMISSIONS_VALIDATION: interview mode must be OFFLINE or ONLINE';
  end if;
  if p_mode = 'OFFLINE' and length(btrim(coalesce(p_venue, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: venue is required for offline interviews';
  end if;
  if p_mode = 'ONLINE' and length(btrim(coalesce(p_meeting_link, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: meeting link is required for online interviews';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  select * into v_round
  from public.admission_interview_rounds
  where id = p_interview_round_id
    and institution_id = v_inst
  for update;
  if not found or v_round.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: interview round is not active';
  end if;
  if v_round.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
    raise exception 'ADMISSIONS_VALIDATION: interview round does not belong to this application offering';
  end if;

  select * into v_review
  from public.admission_eligibility_reviews
  where application_id = p_application_id
    and institution_id = v_inst;
  if not found or v_review.status not in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE') then
    raise exception 'ADMISSIONS_VALIDATION: interview requires ELIGIBLE or CONDITIONALLY_ELIGIBLE status';
  end if;

  for v_map in
    select pa.id, pa.maximum_attempts, pa.requirement_level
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
      raise exception 'ADMISSIONS_VALIDATION: required assessment must be PASS before interview';
    end if;
  end loop;

  if v_round.round_order > 1 then
    select i.* into v_prior
    from public.admission_interviews i
    join public.admission_interview_rounds r
      on r.id = i.interview_round_id
     and r.institution_id = i.institution_id
    where i.application_id = p_application_id
      and i.institution_id = v_inst
      and r.admission_program_offering_id = v_round.admission_program_offering_id
      and r.round_order = v_round.round_order - 1
      and r.status = 'ACTIVE'
      and i.status = 'COMPLETED'
    order by i.attempt_number desc
    limit 1;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: previous interview round must be completed first';
    end if;
    if v_prior.final_recommendation = 'NOT_RECOMMENDED' then
      raise exception 'ADMISSIONS_VALIDATION: previous interview round was not recommended';
    end if;
  end if;

  if exists (
    select 1 from public.admission_interviews i
    where i.application_id = p_application_id
      and i.interview_round_id = p_interview_round_id
      and i.institution_id = v_inst
      and i.status in ('SCHEDULED', 'IN_PROGRESS')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: an active interview already exists for this round';
  end if;

  select coalesce(max(i.attempt_number), 0) + 1 into v_next
  from public.admission_interviews i
  where i.application_id = p_application_id
    and i.interview_round_id = p_interview_round_id
    and i.institution_id = v_inst;

  if v_next > v_round.maximum_attempts then
    raise exception 'ADMISSIONS_VALIDATION: maximum interview attempts (%) already used',
      v_round.maximum_attempts;
  end if;

  insert into public.admission_interviews (
    institution_id, application_id, interview_round_id, attempt_number,
    scheduled_at, duration_minutes, mode, venue, meeting_link, status,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, p_interview_round_id, v_next,
    p_scheduled_at,
    coalesce(nullif(p_duration_minutes, 0), v_round.duration_minutes),
    p_mode,
    nullif(btrim(coalesce(p_venue, '')), ''),
    nullif(btrim(coalesce(p_meeting_link, '')), ''),
    'SCHEDULED',
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  if p_panel_user_ids is not null then
    foreach v_user in array p_panel_user_ids loop
      select * into v_membership
      from public.admissions_staff_memberships m
      where m.user_id = v_user
        and m.institution_id = v_inst
        and m.status = 'ACTIVE'
        and m.role_code in ('PANEL_MEMBER', 'ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'APPLICATION_REVIEWER');
      if not found then
        raise exception 'ADMISSIONS_VALIDATION: panel member is not an eligible active Admissions staff user';
      end if;

      if exists (
        select 1
        from public.admission_interview_panel_assignments a
        join public.admission_interviews i on i.id = a.interview_id
        where a.user_id = v_user
          and a.institution_id = v_inst
          and a.status = 'ACTIVE'
          and i.status in ('SCHEDULED', 'IN_PROGRESS')
          and i.id <> v_row.id
          and i.scheduled_at < v_row.scheduled_at + make_interval(mins => v_row.duration_minutes)
          and v_row.scheduled_at < i.scheduled_at + make_interval(mins => i.duration_minutes)
      ) then
        raise exception 'ADMISSIONS_VALIDATION: panel member has an overlapping interview';
      end if;

      insert into public.admission_interview_panel_assignments (
        institution_id, interview_id, user_id, staff_membership_id, status, assigned_by
      ) values (
        v_inst, v_row.id, v_user, v_membership.id, 'ACTIVE', auth.uid()
      );
      v_panel_count := v_panel_count + 1;
    end loop;
  end if;

  if v_panel_count < v_round.minimum_panel_size then
    raise exception 'ADMISSIONS_VALIDATION: at least % panel member(s) required',
      v_round.minimum_panel_size;
  end if;

  insert into public.admission_interview_events (
    institution_id, interview_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'INTERVIEW_SCHEDULED', null, 'SCHEDULED', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'INTERVIEW_SCHEDULED',
    'ADMISSION_INTERVIEW',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'interview_round_id', v_row.interview_round_id,
      'attempt_number', v_row.attempt_number,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.schedule_admission_interview(
  uuid, uuid, timestamptz, text, text, text, integer, uuid[]
) from public, anon;
grant execute on function public.schedule_admission_interview(
  uuid, uuid, timestamptz, text, text, text, integer, uuid[]
) to authenticated;

-- ---------------------------------------------------------------------------
-- Submit evaluation RPC
-- ---------------------------------------------------------------------------
create or replace function public.submit_admission_interview_evaluation(
  p_evaluation_id uuid,
  p_recommendation text,
  p_remarks text
)
returns public.admission_interview_evaluations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_eval public.admission_interview_evaluations%rowtype;
  v_interview public.admission_interviews%rowtype;
  v_total numeric(8, 2);
  v_missing integer;
begin
  select * into v_eval
  from public.admission_interview_evaluations
  where id = p_evaluation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: evaluation was not found';
  end if;

  if v_eval.evaluator_user_id is distinct from auth.uid()
     and not public.is_admissions_interview_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if v_eval.status = 'SUBMITTED' then
    raise exception 'ADMISSIONS_VALIDATION: submitted evaluations cannot be modified';
  end if;

  if p_recommendation not in ('RECOMMEND', 'HOLD', 'NOT_RECOMMEND') then
    raise exception 'ADMISSIONS_VALIDATION: recommendation is required';
  end if;

  select * into v_interview
  from public.admission_interviews
  where id = v_eval.interview_id
    and institution_id = v_inst;
  if v_interview.status not in ('SCHEDULED', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_VALIDATION: interview is not open for evaluation';
  end if;

  select count(*) into v_missing
  from public.admission_interview_criteria c
  where c.interview_round_id = v_interview.interview_round_id
    and c.institution_id = v_inst
    and c.status = 'ACTIVE'
    and c.is_required = true
    and not exists (
      select 1
      from public.admission_interview_evaluation_scores s
      where s.evaluation_id = v_eval.id
        and s.criterion_id = c.id
    );
  if v_missing > 0 then
    raise exception 'ADMISSIONS_VALIDATION: all required criteria must be scored before submit';
  end if;

  select coalesce(sum(s.score), 0) into v_total
  from public.admission_interview_evaluation_scores s
  where s.evaluation_id = v_eval.id
    and s.institution_id = v_inst;

  update public.admission_interview_evaluations
  set status = 'SUBMITTED',
      total_score = v_total,
      recommendation = p_recommendation,
      remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
      submitted_at = now(),
      updated_at = now()
  where id = p_evaluation_id
    and institution_id = v_inst
  returning * into v_eval;

  if v_interview.status = 'SCHEDULED' then
    update public.admission_interviews
    set status = 'IN_PROGRESS',
        started_at = coalesce(started_at, now()),
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_interview.id
      and institution_id = v_inst;
  end if;

  insert into public.admission_interview_events (
    institution_id, interview_id, event_type, remarks, performed_by
  ) values (
    v_inst, v_eval.interview_id, 'INTERVIEW_EVALUATION_SUBMITTED',
    p_recommendation, auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'INTERVIEW_EVALUATION_SUBMITTED',
    'ADMISSION_INTERVIEW_EVALUATION',
    v_eval.id,
    null,
    jsonb_build_object(
      'id', v_eval.id,
      'interview_id', v_eval.interview_id,
      'total_score', v_eval.total_score,
      'recommendation', v_eval.recommendation
    )
  );

  return v_eval;
end;
$$;

revoke all on function public.submit_admission_interview_evaluation(uuid, text, text)
  from public, anon;
grant execute on function public.submit_admission_interview_evaluation(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Finalize interview RPC
-- ---------------------------------------------------------------------------
create or replace function public.finalize_admission_interview(
  p_interview_id uuid,
  p_recommendation text,
  p_remarks text
)
returns public.admission_interviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_interviews%rowtype;
  v_row public.admission_interviews%rowtype;
  v_round public.admission_interview_rounds%rowtype;
  v_active_panel integer;
  v_submitted integer;
  v_avg numeric(8, 2);
begin
  if not public.is_admissions_interview_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_recommendation not in ('RECOMMENDED', 'HOLD', 'NOT_RECOMMENDED') then
    raise exception 'ADMISSIONS_VALIDATION: final recommendation is required';
  end if;

  select * into v_before
  from public.admission_interviews
  where id = p_interview_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: interview was not found';
  end if;
  if v_before.status = 'COMPLETED' then
    raise exception 'ADMISSIONS_VALIDATION: interview is already finalized';
  end if;
  if v_before.status not in ('SCHEDULED', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_VALIDATION: interview cannot be finalized from %', v_before.status;
  end if;

  select * into v_round
  from public.admission_interview_rounds
  where id = v_before.interview_round_id
    and institution_id = v_inst;

  select count(*) into v_active_panel
  from public.admission_interview_panel_assignments a
  where a.interview_id = p_interview_id
    and a.institution_id = v_inst
    and a.status = 'ACTIVE';
  if v_active_panel < v_round.minimum_panel_size then
    raise exception 'ADMISSIONS_VALIDATION: minimum panel size not met';
  end if;

  select count(*) into v_submitted
  from public.admission_interview_evaluations e
  join public.admission_interview_panel_assignments a
    on a.id = e.panel_assignment_id
  where e.interview_id = p_interview_id
    and e.institution_id = v_inst
    and a.status = 'ACTIVE'
    and e.status = 'SUBMITTED';
  if v_submitted < v_active_panel then
    raise exception 'ADMISSIONS_VALIDATION: all active panel evaluations must be submitted';
  end if;

  select round(avg(e.total_score)::numeric, 2) into v_avg
  from public.admission_interview_evaluations e
  join public.admission_interview_panel_assignments a
    on a.id = e.panel_assignment_id
  where e.interview_id = p_interview_id
    and e.institution_id = v_inst
    and a.status = 'ACTIVE'
    and e.status = 'SUBMITTED';

  update public.admission_interviews
  set status = 'COMPLETED',
      final_score = v_avg,
      final_recommendation = p_recommendation,
      remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
      completed_at = now(),
      finalized_by = auth.uid(),
      finalized_at = now(),
      started_at = coalesce(started_at, now()),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_interview_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_interview_events (
    institution_id, interview_id, event_type, from_status, to_status,
    reason, remarks, performed_by
  ) values (
    v_inst, v_row.id, 'INTERVIEW_FINALIZED', v_before.status, 'COMPLETED',
    p_recommendation, p_remarks, auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'INTERVIEW_FINALIZED',
    'ADMISSION_INTERVIEW',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'final_score', v_row.final_score,
      'final_recommendation', v_row.final_recommendation
    )
  );

  return v_row;
end;
$$;

revoke all on function public.finalize_admission_interview(uuid, text, text)
  from public, anon;
grant execute on function public.finalize_admission_interview(uuid, text, text)
  to authenticated;
