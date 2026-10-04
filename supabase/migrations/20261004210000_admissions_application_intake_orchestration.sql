-- Unified application intake orchestration:
-- expand application_channel, intake receipts, form builder, MET test bank foundation.

-- ---------------------------------------------------------------------------
-- 1. Application channel expansion (non-destructive)
-- ---------------------------------------------------------------------------
alter table public.admission_applications
  drop constraint if exists admission_applications_channel_check;

alter table public.admission_applications
  add constraint admission_applications_channel_check
  check (
    application_channel is null
    or application_channel in (
      'WEBSITE',
      'PUBLIC_FORM',
      'STAFF_ASSISTED',
      'BULK_IMPORT',
      'STUDENT_PORTAL'
    )
  );

comment on column public.admission_applications.application_channel is
  'How the application was started (independent of lead acquisition source).';

-- ---------------------------------------------------------------------------
-- 2. Application intake receipts (idempotent external/bulk submissions)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_application_intake_receipts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  channel text not null,
  external_submission_id text,
  idempotency_key text,
  payload jsonb not null default '{}'::jsonb,
  result text not null default 'RECEIVED',
  reason text,
  applicant_id uuid,
  application_id uuid,
  form_id uuid,
  form_submission_id uuid,
  created_at timestamptz not null default now(),
  constraint admission_application_intake_receipts_channel_check check (
    channel in ('EXTERNAL_WEBSITE', 'PUBLIC_FORM', 'STAFF_MANUAL', 'BULK_IMPORT', 'STUDENT_PORTAL')
  ),
  constraint admission_application_intake_receipts_result_check check (
    result in ('RECEIVED', 'CREATED', 'EXISTING_APPLICATION', 'NEEDS_REVIEW', 'INVALID', 'DUPLICATE')
  )
);

create unique index if not exists admission_application_intake_receipts_idem_uidx
  on public.admission_application_intake_receipts (institution_id, channel, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists admission_application_intake_receipts_ext_uidx
  on public.admission_application_intake_receipts (institution_id, channel, external_submission_id)
  where external_submission_id is not null;

create index if not exists admission_application_intake_receipts_inst_created_idx
  on public.admission_application_intake_receipts (institution_id, created_at desc);

alter table public.admission_application_intake_receipts enable row level security;
alter table public.admission_application_intake_receipts force row level security;
revoke all on table public.admission_application_intake_receipts from public, anon;

create policy admission_application_intake_receipts_select
  on public.admission_application_intake_receipts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.admission_application_intake_receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Form builder
-- ---------------------------------------------------------------------------
create table if not exists public.admission_forms (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  title text not null,
  description text,
  form_type text not null default 'APPLICATION',
  status text not null default 'DRAFT',
  published_version_id uuid,
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_forms_type_check check (
    form_type in ('APPLICATION', 'ENQUIRY', 'CUSTOM')
  ),
  constraint admission_forms_status_check check (
    status in ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED')
  ),
  constraint admission_forms_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_forms_title_not_blank check (length(btrim(title)) > 0)
);

create unique index if not exists admission_forms_inst_code_uidx
  on public.admission_forms (institution_id, lower(btrim(code)));
create index if not exists admission_forms_inst_status_idx
  on public.admission_forms (institution_id, status);
-- Composite uniqueness for (id, institution_id) FKs (required before child FKs)
create unique index if not exists admission_forms_id_institution_uidx
  on public.admission_forms (id, institution_id);

create table if not exists public.admission_form_versions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  form_id uuid not null,
  version_number int not null,
  status text not null default 'DRAFT',
  published_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint admission_form_versions_status_check check (
    status in ('DRAFT', 'PUBLISHED', 'SUPERSEDED')
  ),
  constraint admission_form_versions_form_fkey
    foreign key (form_id, institution_id)
    references public.admission_forms (id, institution_id),
  constraint admission_form_versions_uniq unique (form_id, version_number)
);

alter table public.admission_forms
  drop constraint if exists admission_forms_published_version_fkey;
alter table public.admission_forms
  add constraint admission_forms_published_version_fkey
  foreign key (published_version_id) references public.admission_form_versions (id)
  on delete set null;

create table if not exists public.admission_form_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  form_version_id uuid not null,
  question_key text not null,
  label text not null,
  description text,
  placeholder text,
  question_type text not null,
  required boolean not null default false,
  options jsonb not null default '[]'::jsonb,
  validation jsonb not null default '{}'::jsonb,
  mapping_key text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint admission_form_questions_type_check check (
    question_type in (
      'SHORT_TEXT', 'LONG_TEXT', 'EMAIL', 'PHONE', 'NUMBER', 'DATE',
      'DROPDOWN', 'RADIO', 'CHECKBOX', 'MULTI_SELECT', 'DECLARATION'
    )
  ),
  constraint admission_form_questions_version_fkey
    foreign key (form_version_id)
    references public.admission_form_versions (id) on delete cascade
);

create unique index if not exists admission_form_questions_version_key_uidx
  on public.admission_form_questions (form_version_id, question_key);
create index if not exists admission_form_questions_version_order_idx
  on public.admission_form_questions (form_version_id, sort_order);

create table if not exists public.admission_form_public_links (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  form_id uuid not null,
  slug text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint admission_form_public_links_form_fkey
    foreign key (form_id, institution_id)
    references public.admission_forms (id, institution_id) on delete cascade,
  constraint admission_form_public_links_slug_not_blank check (length(btrim(slug)) > 0)
);

create unique index if not exists admission_form_public_links_slug_uidx
  on public.admission_form_public_links (lower(btrim(slug)));
create unique index if not exists admission_form_public_links_form_uidx
  on public.admission_form_public_links (form_id);

create table if not exists public.admission_form_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  form_id uuid not null,
  form_version_id uuid not null,
  applicant_id uuid,
  application_id uuid,
  status text not null default 'SUBMITTED',
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint admission_form_submissions_status_check check (
    status in ('SUBMITTED', 'PROCESSED', 'REJECTED')
  ),
  constraint admission_form_submissions_form_fkey
    foreign key (form_id, institution_id)
    references public.admission_forms (id, institution_id) on delete restrict
);

create index if not exists admission_form_submissions_inst_created_idx
  on public.admission_form_submissions (institution_id, submitted_at desc);

create table if not exists public.admission_form_answers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  submission_id uuid not null references public.admission_form_submissions (id) on delete cascade,
  question_id uuid not null references public.admission_form_questions (id) on delete restrict,
  question_key text not null,
  mapping_key text,
  value_text text,
  value_json jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admission_form_answers_submission_idx
  on public.admission_form_answers (submission_id);

create trigger admission_forms_set_updated_at
before update on public.admission_forms
for each row execute function public.set_updated_at();

alter table public.admission_forms enable row level security;
alter table public.admission_forms force row level security;
alter table public.admission_form_versions enable row level security;
alter table public.admission_form_versions force row level security;
alter table public.admission_form_questions enable row level security;
alter table public.admission_form_questions force row level security;
alter table public.admission_form_public_links enable row level security;
alter table public.admission_form_public_links force row level security;
alter table public.admission_form_submissions enable row level security;
alter table public.admission_form_submissions force row level security;
alter table public.admission_form_answers enable row level security;
alter table public.admission_form_answers force row level security;

revoke all on table public.admission_forms from public, anon;
revoke all on table public.admission_form_versions from public, anon;
revoke all on table public.admission_form_questions from public, anon;
revoke all on table public.admission_form_public_links from public, anon;
revoke all on table public.admission_form_submissions from public, anon;
revoke all on table public.admission_form_answers from public, anon;

create policy admission_forms_staff_all
  on public.admission_forms for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_form_versions_staff_all
  on public.admission_form_versions for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_form_questions_staff_all
  on public.admission_form_questions for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_form_public_links_staff_all
  on public.admission_form_public_links for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_form_submissions_staff_select
  on public.admission_form_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_form_answers_staff_select
  on public.admission_form_answers for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select, insert, update on table public.admission_forms to authenticated;
grant select, insert, update on table public.admission_form_versions to authenticated;
grant select, insert, update, delete on table public.admission_form_questions to authenticated;
grant select, insert, update on table public.admission_form_public_links to authenticated;
grant select on table public.admission_form_submissions to authenticated;
grant select on table public.admission_form_answers to authenticated;

-- ---------------------------------------------------------------------------
-- 4. MET test bank foundation (separate from form engine)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_met_tests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  title text not null,
  description text,
  status text not null default 'DRAFT',
  duration_minutes int not null default 60,
  pass_mark numeric(6,2) not null default 40,
  attempts_allowed int not null default 1,
  available_from timestamptz,
  available_until timestamptz,
  auto_submit_on_timeout boolean not null default true,
  randomize_questions boolean not null default false,
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_met_tests_status_check check (
    status in ('DRAFT', 'PUBLISHED', 'ARCHIVED')
  ),
  constraint admission_met_tests_duration_check check (duration_minutes between 5 and 480),
  constraint admission_met_tests_attempts_check check (attempts_allowed between 1 and 10)
);

create unique index if not exists admission_met_tests_inst_code_uidx
  on public.admission_met_tests (institution_id, lower(btrim(code)));

create table if not exists public.admission_met_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  test_id uuid not null references public.admission_met_tests (id) on delete cascade,
  question_type text not null,
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  correct_answer jsonb not null default '[]'::jsonb,
  marks numeric(8,2) not null default 1,
  negative_marks numeric(8,2) not null default 0,
  explanation text,
  section_label text,
  difficulty text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint admission_met_questions_type_check check (
    question_type in ('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NUMBER', 'SHORT_TEXT')
  )
);

create index if not exists admission_met_questions_test_order_idx
  on public.admission_met_questions (test_id, sort_order);

create trigger admission_met_tests_set_updated_at
before update on public.admission_met_tests
for each row execute function public.set_updated_at();

alter table public.admission_met_tests enable row level security;
alter table public.admission_met_tests force row level security;
alter table public.admission_met_questions enable row level security;
alter table public.admission_met_questions force row level security;
revoke all on table public.admission_met_tests from public, anon;
revoke all on table public.admission_met_questions from public, anon;

create policy admission_met_tests_staff_all
  on public.admission_met_tests for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_met_questions_staff_all
  on public.admission_met_questions for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select, insert, update on table public.admission_met_tests to authenticated;
grant select, insert, update, delete on table public.admission_met_questions to authenticated;
