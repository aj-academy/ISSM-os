-- Academic Assessment question bank (local / not applied to shared QA).
-- Mirrors admission_met_questions fields for native Academics Assessment Center builder.
-- Do NOT apply this migration against shared QA or production from local tooling.
-- Localhost can fall back to data/local-demo/academic-assessment-questions.json
-- when the table is absent and ISSM local demo mode is enabled.

create table if not exists public.academic_assessment_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  assessment_id uuid not null references public.academic_assessments (id) on delete cascade,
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
  constraint academic_assessment_questions_type_check check (
    question_type in ('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NUMBER', 'SHORT_TEXT')
  )
);

create index if not exists academic_assessment_questions_assessment_order_idx
  on public.academic_assessment_questions (assessment_id, sort_order);

create index if not exists academic_assessment_questions_institution_idx
  on public.academic_assessment_questions (institution_id, assessment_id);

comment on table public.academic_assessment_questions is
  'Native question bank for academic assessments. Local migration only — not applied to shared QA.';

alter table public.academic_assessment_questions enable row level security;
alter table public.academic_assessment_questions force row level security;

revoke all on table public.academic_assessment_questions from public, anon;

-- RLS stubs: staff only (answer keys must never reach students via this table).
-- Writers who can update drafts may mutate questions for DRAFT assessments.
create policy academic_assessment_questions_select_staff
on public.academic_assessment_questions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = assessment_id
      and a.institution_id = academic_assessment_questions.institution_id
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(
            a.programme_id, a.batch_id, a.semester_id, a.section_id
          )
        )
        or public.faculty_has_subject_assignment_for_date(
          a.programme_id,
          a.batch_id,
          a.semester_id,
          a.section_id,
          a.subject_id,
          public.academic_assessment_civil_date(a.institution_id, a.starts_at)
        )
      )
  )
);

create policy academic_assessment_questions_write_draft_staff
on public.academic_assessment_questions
for all to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = assessment_id
      and a.institution_id = academic_assessment_questions.institution_id
      and a.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(
            a.programme_id, a.batch_id, a.semester_id, a.section_id
          )
        )
        or public.faculty_has_subject_assignment_for_date(
          a.programme_id,
          a.batch_id,
          a.semester_id,
          a.section_id,
          a.subject_id,
          public.academic_assessment_civil_date(a.institution_id, a.starts_at)
        )
      )
  )
)
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = assessment_id
      and a.institution_id = academic_assessment_questions.institution_id
      and a.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(
            a.programme_id, a.batch_id, a.semester_id, a.section_id
          )
        )
        or public.faculty_has_subject_assignment_for_date(
          a.programme_id,
          a.batch_id,
          a.semester_id,
          a.section_id,
          a.subject_id,
          public.academic_assessment_civil_date(a.institution_id, a.starts_at)
        )
      )
  )
);

grant select, insert, update, delete on table public.academic_assessment_questions to authenticated;
