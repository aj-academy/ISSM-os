-- ISSM College OS
-- Admissions Phase 5: Eligibility Review + MET / Assessment.
-- Additive only. Stacked on Phase 4.
-- Does not implement Interview, Offer, Fees, Student creation, or applicant portal.
-- Does not implement online exam engine / question bank / proctoring.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_eligibility_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_eligibility_reader() from public, anon;
grant execute on function public.is_admissions_eligibility_reader() to authenticated;

create or replace function public.is_admissions_eligibility_reviewer()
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

revoke all on function public.is_admissions_eligibility_reviewer() from public, anon;
grant execute on function public.is_admissions_eligibility_reviewer() to authenticated;

create or replace function public.is_admissions_eligibility_configurer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_setup_manager();
$$;

revoke all on function public.is_admissions_eligibility_configurer() from public, anon;
grant execute on function public.is_admissions_eligibility_configurer() to authenticated;

create or replace function public.is_admissions_assessment_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_assessment_reader() from public, anon;
grant execute on function public.is_admissions_assessment_reader() to authenticated;

create or replace function public.is_admissions_assessment_scheduler()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_applications_writer();
$$;

revoke all on function public.is_admissions_assessment_scheduler() from public, anon;
grant execute on function public.is_admissions_assessment_scheduler() to authenticated;

create or replace function public.is_admissions_assessment_evaluator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_eligibility_reviewer();
$$;

revoke all on function public.is_admissions_assessment_evaluator() from public, anon;
grant execute on function public.is_admissions_assessment_evaluator() to authenticated;

create or replace function public.is_admissions_assessment_configurer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_setup_manager();
$$;

revoke all on function public.is_admissions_assessment_configurer() from public, anon;
grant execute on function public.is_admissions_assessment_configurer() to authenticated;

-- ---------------------------------------------------------------------------
-- admission_eligibility_rules
-- ---------------------------------------------------------------------------
create table public.admission_eligibility_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  category text not null default 'CUSTOM',
  criteria jsonb not null default '{}'::jsonb,
  is_mandatory boolean not null default true,
  display_order integer not null default 100,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_eligibility_rules_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_eligibility_rules_category_check check (
    category in ('ACADEMIC', 'DOCUMENT', 'AGE', 'EXPERIENCE', 'CUSTOM')
  ),
  constraint admission_eligibility_rules_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_eligibility_rules_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_eligibility_rules_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_eligibility_rules_display_order_check check (display_order >= 0),
  constraint admission_eligibility_rules_criteria_object_check check (jsonb_typeof(criteria) = 'object')
);

comment on table public.admission_eligibility_rules is
  'Programme-offering eligibility rules. Criteria is controlled JSON, never executable code.';

create unique index admission_eligibility_rules_id_institution_uidx
  on public.admission_eligibility_rules (id, institution_id);
create unique index admission_eligibility_rules_active_offering_code_uidx
  on public.admission_eligibility_rules (admission_program_offering_id, lower(btrim(code)))
  where status = 'ACTIVE';
create index admission_eligibility_rules_offering_idx
  on public.admission_eligibility_rules (admission_program_offering_id, display_order);
create index admission_eligibility_rules_institution_status_idx
  on public.admission_eligibility_rules (institution_id, status);

create trigger admission_eligibility_rules_set_updated_at
before update on public.admission_eligibility_rules
for each row execute function public.set_updated_at();

alter table public.admission_eligibility_rules enable row level security;
alter table public.admission_eligibility_rules force row level security;
revoke all on table public.admission_eligibility_rules from public, anon, authenticated;
grant select, insert, update on table public.admission_eligibility_rules to authenticated;

create policy admission_eligibility_rules_select_reader
  on public.admission_eligibility_rules for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reader()
  );

create policy admission_eligibility_rules_insert_configurer
  on public.admission_eligibility_rules for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_configurer()
  );

create policy admission_eligibility_rules_update_configurer
  on public.admission_eligibility_rules for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_eligibility_reviews
-- ---------------------------------------------------------------------------
create table public.admission_eligibility_reviews (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  status text not null default 'PENDING',
  decision_reason text,
  conditions text,
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_eligibility_reviews_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_eligibility_reviews_status_check check (
    status in (
      'PENDING',
      'IN_REVIEW',
      'ELIGIBLE',
      'CONDITIONALLY_ELIGIBLE',
      'NOT_ELIGIBLE',
      'PENDING_INFORMATION'
    )
  ),
  constraint admission_eligibility_reviews_conditional_reason_check check (
    (status = 'CONDITIONALLY_ELIGIBLE' and length(btrim(coalesce(conditions, ''))) > 0)
    or (status is distinct from 'CONDITIONALLY_ELIGIBLE')
  ),
  constraint admission_eligibility_reviews_not_eligible_reason_check check (
    (status = 'NOT_ELIGIBLE' and length(btrim(coalesce(decision_reason, ''))) > 0)
    or (status is distinct from 'NOT_ELIGIBLE')
  )
);

comment on table public.admission_eligibility_reviews is
  'One current eligibility review per application. History retained via events.';

create unique index admission_eligibility_reviews_id_institution_uidx
  on public.admission_eligibility_reviews (id, institution_id);
create unique index admission_eligibility_reviews_application_uidx
  on public.admission_eligibility_reviews (application_id);
create index admission_eligibility_reviews_institution_status_idx
  on public.admission_eligibility_reviews (institution_id, status);

create trigger admission_eligibility_reviews_set_updated_at
before update on public.admission_eligibility_reviews
for each row execute function public.set_updated_at();

alter table public.admission_eligibility_reviews enable row level security;
alter table public.admission_eligibility_reviews force row level security;
revoke all on table public.admission_eligibility_reviews from public, anon, authenticated;
grant select, insert, update on table public.admission_eligibility_reviews to authenticated;

create policy admission_eligibility_reviews_select_reader
  on public.admission_eligibility_reviews for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reader()
  );

create policy admission_eligibility_reviews_insert_reviewer
  on public.admission_eligibility_reviews for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  );

create policy admission_eligibility_reviews_update_reviewer
  on public.admission_eligibility_reviews for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  );

-- ---------------------------------------------------------------------------
-- admission_eligibility_rule_results
-- ---------------------------------------------------------------------------
create table public.admission_eligibility_rule_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  eligibility_review_id uuid not null
    references public.admission_eligibility_reviews (id) on delete restrict,
  eligibility_rule_id uuid not null
    references public.admission_eligibility_rules (id) on delete restrict,
  result_status text not null default 'PENDING',
  remarks text,
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_eligibility_rule_results_review_institution_fkey
    foreign key (eligibility_review_id, institution_id)
    references public.admission_eligibility_reviews (id, institution_id)
    on delete restrict,
  constraint admission_eligibility_rule_results_rule_institution_fkey
    foreign key (eligibility_rule_id, institution_id)
    references public.admission_eligibility_rules (id, institution_id)
    on delete restrict,
  constraint admission_eligibility_rule_results_status_check check (
    result_status in ('PENDING', 'SATISFIED', 'NOT_SATISFIED', 'WAIVED', 'NOT_APPLICABLE')
  )
);

comment on table public.admission_eligibility_rule_results is
  'Per-rule outcomes for an eligibility review. Makes final decisions explainable.';

create unique index admission_eligibility_rule_results_id_institution_uidx
  on public.admission_eligibility_rule_results (id, institution_id);
create unique index admission_eligibility_rule_results_review_rule_uidx
  on public.admission_eligibility_rule_results (eligibility_review_id, eligibility_rule_id);
create index admission_eligibility_rule_results_institution_idx
  on public.admission_eligibility_rule_results (institution_id, result_status);

create trigger admission_eligibility_rule_results_set_updated_at
before update on public.admission_eligibility_rule_results
for each row execute function public.set_updated_at();

alter table public.admission_eligibility_rule_results enable row level security;
alter table public.admission_eligibility_rule_results force row level security;
revoke all on table public.admission_eligibility_rule_results from public, anon, authenticated;
grant select, insert, update on table public.admission_eligibility_rule_results to authenticated;

create policy admission_eligibility_rule_results_select_reader
  on public.admission_eligibility_rule_results for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reader()
  );

create policy admission_eligibility_rule_results_insert_reviewer
  on public.admission_eligibility_rule_results for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  );

create policy admission_eligibility_rule_results_update_reviewer
  on public.admission_eligibility_rule_results for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  );

-- ---------------------------------------------------------------------------
-- admission_eligibility_events (append-only)
-- ---------------------------------------------------------------------------
create table public.admission_eligibility_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  eligibility_review_id uuid not null
    references public.admission_eligibility_reviews (id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_eligibility_events_review_institution_fkey
    foreign key (eligibility_review_id, institution_id)
    references public.admission_eligibility_reviews (id, institution_id)
    on delete restrict,
  constraint admission_eligibility_events_to_status_check check (
    to_status in (
      'PENDING',
      'IN_REVIEW',
      'ELIGIBLE',
      'CONDITIONALLY_ELIGIBLE',
      'NOT_ELIGIBLE',
      'PENDING_INFORMATION'
    )
  )
);

comment on table public.admission_eligibility_events is
  'Append-only eligibility review status history.';

create index admission_eligibility_events_review_idx
  on public.admission_eligibility_events (eligibility_review_id, performed_at desc);
create index admission_eligibility_events_institution_idx
  on public.admission_eligibility_events (institution_id, performed_at desc);

alter table public.admission_eligibility_events enable row level security;
alter table public.admission_eligibility_events force row level security;
revoke all on table public.admission_eligibility_events from public, anon, authenticated;
grant select, insert on table public.admission_eligibility_events to authenticated;

create policy admission_eligibility_events_select_reader
  on public.admission_eligibility_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reader()
  );

create policy admission_eligibility_events_insert_reviewer
  on public.admission_eligibility_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_eligibility_reviewer()
  );

-- ---------------------------------------------------------------------------
-- admission_assessment_definitions
-- ---------------------------------------------------------------------------
create table public.admission_assessment_definitions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  assessment_type text not null default 'MET',
  maximum_marks numeric(8, 2) not null default 100,
  pass_marks numeric(8, 2) not null default 50,
  duration_minutes integer,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_assessment_definitions_type_check check (
    assessment_type in ('MET', 'APTITUDE', 'WRITTEN_TEST', 'CUSTOM')
  ),
  constraint admission_assessment_definitions_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_assessment_definitions_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_assessment_definitions_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_assessment_definitions_marks_check check (
    maximum_marks > 0
    and pass_marks >= 0
    and pass_marks <= maximum_marks
  ),
  constraint admission_assessment_definitions_duration_check check (
    duration_minutes is null or duration_minutes > 0
  )
);

comment on table public.admission_assessment_definitions is
  'Institution-scoped admissions assessment definitions (MET and related). Not an exam engine.';

create unique index admission_assessment_definitions_id_institution_uidx
  on public.admission_assessment_definitions (id, institution_id);
create unique index admission_assessment_definitions_institution_code_uidx
  on public.admission_assessment_definitions (institution_id, lower(btrim(code)));
create index admission_assessment_definitions_institution_status_idx
  on public.admission_assessment_definitions (institution_id, status);

create trigger admission_assessment_definitions_set_updated_at
before update on public.admission_assessment_definitions
for each row execute function public.set_updated_at();

alter table public.admission_assessment_definitions enable row level security;
alter table public.admission_assessment_definitions force row level security;
revoke all on table public.admission_assessment_definitions from public, anon, authenticated;
grant select, insert, update on table public.admission_assessment_definitions to authenticated;

create policy admission_assessment_definitions_select_reader
  on public.admission_assessment_definitions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_reader()
  );

create policy admission_assessment_definitions_insert_configurer
  on public.admission_assessment_definitions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  );

create policy admission_assessment_definitions_update_configurer
  on public.admission_assessment_definitions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_program_assessments
-- ---------------------------------------------------------------------------
create table public.admission_program_assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  assessment_definition_id uuid not null
    references public.admission_assessment_definitions (id) on delete restrict,
  requirement_level text not null default 'REQUIRED',
  maximum_attempts integer not null default 1,
  pass_marks_override numeric(8, 2),
  instructions text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_program_assessments_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_program_assessments_definition_institution_fkey
    foreign key (assessment_definition_id, institution_id)
    references public.admission_assessment_definitions (id, institution_id)
    on delete restrict,
  constraint admission_program_assessments_level_check check (
    requirement_level in ('REQUIRED', 'OPTIONAL')
  ),
  constraint admission_program_assessments_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_program_assessments_attempts_check check (
    maximum_attempts >= 1 and maximum_attempts <= 10
  ),
  constraint admission_program_assessments_pass_override_check check (
    pass_marks_override is null or pass_marks_override >= 0
  )
);

comment on table public.admission_program_assessments is
  'Maps assessment definitions to programme offerings with attempt limits.';

create unique index admission_program_assessments_id_institution_uidx
  on public.admission_program_assessments (id, institution_id);
create unique index admission_program_assessments_active_offering_def_uidx
  on public.admission_program_assessments (admission_program_offering_id, assessment_definition_id)
  where status = 'ACTIVE';
create index admission_program_assessments_offering_idx
  on public.admission_program_assessments (admission_program_offering_id, status);
create index admission_program_assessments_institution_status_idx
  on public.admission_program_assessments (institution_id, status);

create trigger admission_program_assessments_set_updated_at
before update on public.admission_program_assessments
for each row execute function public.set_updated_at();

alter table public.admission_program_assessments enable row level security;
alter table public.admission_program_assessments force row level security;
revoke all on table public.admission_program_assessments from public, anon, authenticated;
grant select, insert, update on table public.admission_program_assessments to authenticated;

create policy admission_program_assessments_select_reader
  on public.admission_program_assessments for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_reader()
  );

create policy admission_program_assessments_insert_configurer
  on public.admission_program_assessments for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  );

create policy admission_program_assessments_update_configurer
  on public.admission_program_assessments for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_assessment_attempts
-- ---------------------------------------------------------------------------
create table public.admission_assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  program_assessment_id uuid not null
    references public.admission_program_assessments (id) on delete restrict,
  assessment_definition_id uuid not null
    references public.admission_assessment_definitions (id) on delete restrict,
  attempt_number integer not null,
  scheduled_at timestamptz,
  mode text not null default 'OFFLINE',
  venue_or_link text,
  attempt_status text not null default 'SCHEDULED',
  maximum_marks numeric(8, 2) not null,
  pass_marks numeric(8, 2) not null,
  score numeric(8, 2),
  result text not null default 'PENDING',
  evaluated_by uuid references public.users (id) on delete restrict,
  evaluated_at timestamptz,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_assessment_attempts_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_assessment_attempts_mapping_institution_fkey
    foreign key (program_assessment_id, institution_id)
    references public.admission_program_assessments (id, institution_id)
    on delete restrict,
  constraint admission_assessment_attempts_definition_institution_fkey
    foreign key (assessment_definition_id, institution_id)
    references public.admission_assessment_definitions (id, institution_id)
    on delete restrict,
  constraint admission_assessment_attempts_mode_check check (mode in ('OFFLINE', 'ONLINE')),
  constraint admission_assessment_attempts_status_check check (
    attempt_status in ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')
  ),
  constraint admission_assessment_attempts_result_check check (
    result in ('PENDING', 'PASS', 'FAIL')
  ),
  constraint admission_assessment_attempts_number_check check (attempt_number >= 1),
  constraint admission_assessment_attempts_marks_check check (
    maximum_marks > 0
    and pass_marks >= 0
    and pass_marks <= maximum_marks
  ),
  constraint admission_assessment_attempts_score_check check (
    score is null or (score >= 0 and score <= maximum_marks)
  ),
  constraint admission_assessment_attempts_result_consistency_check check (
    (result = 'PENDING' and score is null and evaluated_at is null and evaluated_by is null)
    or (
      result in ('PASS', 'FAIL')
      and score is not null
      and evaluated_at is not null
      and evaluated_by is not null
      and attempt_status = 'COMPLETED'
    )
  )
);

comment on table public.admission_assessment_attempts is
  'Scheduled assessment attempts with separate attendance status and PASS/FAIL result.';

create unique index admission_assessment_attempts_id_institution_uidx
  on public.admission_assessment_attempts (id, institution_id);
create unique index admission_assessment_attempts_number_uidx
  on public.admission_assessment_attempts (application_id, program_assessment_id, attempt_number);
create index admission_assessment_attempts_application_idx
  on public.admission_assessment_attempts (application_id, attempt_status);
create index admission_assessment_attempts_institution_status_idx
  on public.admission_assessment_attempts (institution_id, attempt_status, scheduled_at);

create trigger admission_assessment_attempts_set_updated_at
before update on public.admission_assessment_attempts
for each row execute function public.set_updated_at();

alter table public.admission_assessment_attempts enable row level security;
alter table public.admission_assessment_attempts force row level security;
revoke all on table public.admission_assessment_attempts from public, anon, authenticated;
grant select, insert, update on table public.admission_assessment_attempts to authenticated;

create policy admission_assessment_attempts_select_reader
  on public.admission_assessment_attempts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_reader()
  );

create policy admission_assessment_attempts_insert_scheduler
  on public.admission_assessment_attempts for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_scheduler()
  );

create policy admission_assessment_attempts_update_ops
  on public.admission_assessment_attempts for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_assessment_scheduler()
      or public.is_admissions_assessment_evaluator()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_assessment_scheduler()
      or public.is_admissions_assessment_evaluator()
    )
  );

-- ---------------------------------------------------------------------------
-- Eligibility transition RPC
-- ---------------------------------------------------------------------------
create or replace function public.transition_admission_eligibility_review(
  p_review_id uuid,
  p_to_status text,
  p_decision_reason text,
  p_conditions text,
  p_remarks text
)
returns public.admission_eligibility_reviews
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_eligibility_reviews%rowtype;
  v_row public.admission_eligibility_reviews%rowtype;
  v_allowed boolean := false;
begin
  if not public.is_admissions_eligibility_reviewer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_eligibility_reviews
  where id = p_review_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: eligibility review was not found';
  end if;

  if p_to_status = 'IN_REVIEW' and v_before.status in ('PENDING', 'PENDING_INFORMATION') then
    v_allowed := true;
  elsif p_to_status = 'ELIGIBLE' and v_before.status = 'IN_REVIEW' then
    v_allowed := true;
  elsif p_to_status = 'CONDITIONALLY_ELIGIBLE' and v_before.status = 'IN_REVIEW' then
    v_allowed := true;
  elsif p_to_status = 'NOT_ELIGIBLE' and v_before.status = 'IN_REVIEW' then
    v_allowed := true;
  elsif p_to_status = 'PENDING_INFORMATION' and v_before.status = 'IN_REVIEW' then
    v_allowed := true;
  elsif p_to_status = 'IN_REVIEW'
    and v_before.status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'NOT_ELIGIBLE') then
    -- controlled reopen for correction
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'ADMISSIONS_VALIDATION: eligibility cannot move from % to %',
      v_before.status, p_to_status;
  end if;

  if p_to_status = 'CONDITIONALLY_ELIGIBLE' and length(btrim(coalesce(p_conditions, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: conditions are required for conditional eligibility';
  end if;

  if p_to_status = 'NOT_ELIGIBLE' and length(btrim(coalesce(p_decision_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: decision reason is required when not eligible';
  end if;

  update public.admission_eligibility_reviews
  set status = p_to_status,
      decision_reason = case
        when p_to_status = 'NOT_ELIGIBLE' then btrim(p_decision_reason)
        when p_to_status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'PENDING_INFORMATION')
          then nullif(btrim(coalesce(p_decision_reason, '')), '')
        else decision_reason
      end,
      conditions = case
        when p_to_status = 'CONDITIONALLY_ELIGIBLE' then btrim(p_conditions)
        when p_to_status in ('ELIGIBLE', 'NOT_ELIGIBLE') then null
        else conditions
      end,
      reviewed_by = case
        when p_to_status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'NOT_ELIGIBLE') then auth.uid()
        else reviewed_by
      end,
      reviewed_at = case
        when p_to_status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'NOT_ELIGIBLE') then now()
        when p_to_status = 'IN_REVIEW' and v_before.status <> 'IN_REVIEW' then null
        else reviewed_at
      end,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_review_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_eligibility_events (
    institution_id, eligibility_review_id, from_status, to_status,
    reason, remarks, performed_by
  ) values (
    v_inst, v_row.id, v_before.status, p_to_status,
    nullif(btrim(coalesce(p_decision_reason, coalesce(p_conditions, ''))), ''),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    case
      when p_to_status = 'IN_REVIEW' and v_before.status in ('PENDING', 'PENDING_INFORMATION')
        then 'ELIGIBILITY_REVIEW_STARTED'
      when p_to_status = 'IN_REVIEW' then 'ELIGIBILITY_REVIEW_REOPENED'
      else 'ELIGIBILITY_DECISION_FINALIZED'
    end,
    'ADMISSION_ELIGIBILITY_REVIEW',
    v_row.id,
    jsonb_build_object(
      'id', v_before.id,
      'application_id', v_before.application_id,
      'status', v_before.status
    ),
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.transition_admission_eligibility_review(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.transition_admission_eligibility_review(uuid, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Schedule assessment attempt RPC (eligibility gate + concurrency-safe numbering)
-- ---------------------------------------------------------------------------
create or replace function public.schedule_admission_assessment_attempt(
  p_application_id uuid,
  p_program_assessment_id uuid,
  p_scheduled_at timestamptz,
  p_mode text,
  p_venue_or_link text
)
returns public.admission_assessment_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_map public.admission_program_assessments%rowtype;
  v_def public.admission_assessment_definitions%rowtype;
  v_review public.admission_eligibility_reviews%rowtype;
  v_next integer;
  v_pass numeric(8, 2);
  v_row public.admission_assessment_attempts%rowtype;
begin
  if not public.is_admissions_assessment_scheduler() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_mode is distinct from 'OFFLINE' and p_mode is distinct from 'ONLINE' then
    raise exception 'ADMISSIONS_VALIDATION: assessment mode must be OFFLINE or ONLINE';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  select * into v_map
  from public.admission_program_assessments
  where id = p_program_assessment_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: programme assessment mapping was not found';
  end if;
  if v_map.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: programme assessment mapping is inactive';
  end if;
  if v_map.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
    raise exception 'ADMISSIONS_VALIDATION: assessment mapping does not belong to this application offering';
  end if;

  select * into v_def
  from public.admission_assessment_definitions
  where id = v_map.assessment_definition_id
    and institution_id = v_inst;
  if not found or v_def.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: assessment definition is not active';
  end if;

  select * into v_review
  from public.admission_eligibility_reviews
  where application_id = p_application_id
    and institution_id = v_inst;
  if not found or v_review.status not in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE') then
    raise exception 'ADMISSIONS_VALIDATION: assessment can only be scheduled when eligibility is ELIGIBLE or CONDITIONALLY_ELIGIBLE';
  end if;

  if exists (
    select 1
    from public.admission_assessment_attempts a
    where a.application_id = p_application_id
      and a.program_assessment_id = p_program_assessment_id
      and a.institution_id = v_inst
      and a.attempt_status = 'SCHEDULED'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: a scheduled attempt already exists for this assessment';
  end if;

  select coalesce(max(a.attempt_number), 0) + 1 into v_next
  from public.admission_assessment_attempts a
  where a.application_id = p_application_id
    and a.program_assessment_id = p_program_assessment_id
    and a.institution_id = v_inst;

  if v_next > v_map.maximum_attempts then
    raise exception 'ADMISSIONS_VALIDATION: maximum attempts (%) already used', v_map.maximum_attempts;
  end if;

  v_pass := coalesce(v_map.pass_marks_override, v_def.pass_marks);
  if v_pass > v_def.maximum_marks then
    raise exception 'ADMISSIONS_VALIDATION: pass marks cannot exceed maximum marks';
  end if;

  insert into public.admission_assessment_attempts (
    institution_id, application_id, program_assessment_id, assessment_definition_id,
    attempt_number, scheduled_at, mode, venue_or_link, attempt_status,
    maximum_marks, pass_marks, score, result, created_by, updated_by
  ) values (
    v_inst, p_application_id, p_program_assessment_id, v_def.id,
    v_next, p_scheduled_at, p_mode, nullif(btrim(coalesce(p_venue_or_link, '')), ''),
    'SCHEDULED', v_def.maximum_marks, v_pass, null, 'PENDING', auth.uid(), auth.uid()
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'ASSESSMENT_SCHEDULED',
    'ADMISSION_ASSESSMENT_ATTEMPT',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'program_assessment_id', v_row.program_assessment_id,
      'attempt_number', v_row.attempt_number,
      'attempt_status', v_row.attempt_status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.schedule_admission_assessment_attempt(uuid, uuid, timestamptz, text, text)
  from public, anon;
grant execute on function public.schedule_admission_assessment_attempt(uuid, uuid, timestamptz, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Record assessment result RPC (server-derived PASS/FAIL)
-- ---------------------------------------------------------------------------
create or replace function public.record_admission_assessment_result(
  p_attempt_id uuid,
  p_score numeric,
  p_remarks text
)
returns public.admission_assessment_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_assessment_attempts%rowtype;
  v_row public.admission_assessment_attempts%rowtype;
  v_result text;
begin
  if not public.is_admissions_assessment_evaluator() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_assessment_attempts
  where id = p_attempt_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: assessment attempt was not found';
  end if;

  if v_before.attempt_status not in ('SCHEDULED', 'COMPLETED') then
    raise exception 'ADMISSIONS_VALIDATION: results can only be recorded for SCHEDULED or COMPLETED attempts';
  end if;

  if p_score is null or p_score < 0 or p_score > v_before.maximum_marks then
    raise exception 'ADMISSIONS_VALIDATION: score must be between 0 and %', v_before.maximum_marks;
  end if;

  if p_score >= v_before.pass_marks then
    v_result := 'PASS';
  else
    v_result := 'FAIL';
  end if;

  update public.admission_assessment_attempts
  set attempt_status = 'COMPLETED',
      score = p_score,
      result = v_result,
      evaluated_by = auth.uid(),
      evaluated_at = now(),
      remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_attempt_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    case when v_before.result = 'PENDING' then 'ASSESSMENT_RESULT_RECORDED'
         else 'ASSESSMENT_RESULT_CORRECTED'
    end,
    'ADMISSION_ASSESSMENT_ATTEMPT',
    v_row.id,
    jsonb_build_object(
      'id', v_before.id,
      'score', v_before.score,
      'result', v_before.result,
      'attempt_status', v_before.attempt_status
    ),
    jsonb_build_object(
      'id', v_row.id,
      'score', v_row.score,
      'result', v_row.result,
      'attempt_status', v_row.attempt_status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.record_admission_assessment_result(uuid, numeric, text)
  from public, anon;
grant execute on function public.record_admission_assessment_result(uuid, numeric, text)
  to authenticated;
