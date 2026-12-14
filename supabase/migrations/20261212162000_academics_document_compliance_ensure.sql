-- Academics document compliance ensure (post-20261023 operational delta).
-- Does NOT recreate E4 tables/RPCs from 20261023090000 — apply those migrations first.
-- Aligns storage helpers + submissions scope_guard with validated QA permanent install
-- (DOCUMENT_COMPLIANCE_FORWARD.sql). Excludes QA fixtures.
-- Rollback: docs/performance/evidence/final-closure/release/ACADEMICS_RELEASE_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK.sql

do $$
begin
  if to_regclass('public.academic_document_requirements') is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_document_requirements missing. For Production, apply supabase migrations 20261023090000_academic_student_document_compliance.sql, 20261023091500_academic_compliance_match_row_security.sql, and 20261023093000_academic_compliance_helper_execute_grants.sql via normal migration history before 20261212162000.';
  end if;
  if to_regclass('public.academic_document_submissions') is null
     or to_regclass('public.academic_document_review_events') is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: compliance tables incomplete; finish 20261023090000 before 20261212162000.';
  end if;
  if to_regprocedure('public.academic_compliance_can_review_student(uuid)') is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_compliance_can_review_student missing';
  end if;
end $$;

-- Storage path helpers + hardened access (exact validated Document Compliance forward)
create or replace function public.academic_documents_storage_path_kind(object_name text)
returns text
language sql
immutable
as $$
  select case
    when split_part(object_name, '/', 2) = 'submissions' then 'SUBMISSION'
    when split_part(object_name, '/', 2) in ('STUDENT', 'FACULTY') then 'REPOSITORY'
    else 'UNKNOWN'
  end;
$$;

revoke all on function public.academic_documents_storage_path_kind(text)
  from public, anon;
grant execute on function public.academic_documents_storage_path_kind(text) to authenticated;

create or replace function public.academic_documents_storage_submission_requirement_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 3), '')::uuid;
$$;

create or replace function public.academic_documents_storage_submission_student_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 4), '')::uuid;
$$;

revoke all on function public.academic_documents_storage_submission_requirement_id(text)
  from public, anon;
revoke all on function public.academic_documents_storage_submission_student_id(text)
  from public, anon;
grant execute on function public.academic_documents_storage_submission_requirement_id(text)
  to authenticated;
grant execute on function public.academic_documents_storage_submission_student_id(text)
  to authenticated;

create or replace function public.academic_documents_storage_can_access(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and public.academic_documents_storage_institution_id(object_name)
      = public.current_app_user_institution_id()
    and (
      case public.academic_documents_storage_path_kind(object_name)
        when 'SUBMISSION' then (
          public.is_academic_admin()
          or public.academic_documents_storage_submission_student_id(object_name)
            = public.current_student_profile_id()
          or public.academic_compliance_can_review_student(
            public.academic_documents_storage_submission_student_id(object_name)
          )
        )
        when 'REPOSITORY' then (
          public.is_academic_admin()
          or (
            public.academic_documents_storage_owner_type(object_name) = 'STUDENT'
            and public.academic_documents_storage_owner_profile_id(object_name)
              = public.current_student_profile_id()
          )
          or (
            public.academic_documents_storage_owner_type(object_name) = 'FACULTY'
            and public.academic_documents_storage_owner_profile_id(object_name)
              = public.current_faculty_profile_id()
          )
          or public.academic_documents_coordinator_can_access_owner(
            public.academic_documents_storage_owner_type(object_name),
            public.academic_documents_storage_owner_profile_id(object_name)
          )
        )
        else false
      end
    );
$$;

revoke all on function public.academic_documents_storage_can_access(text)
  from public, anon;
grant execute on function public.academic_documents_storage_can_access(text) to authenticated;

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

notify pgrst, 'reload schema';

-- Re-apply operational scope guard for academic_document_submissions (validated permanent install)
do $$
declare
  tbl text := 'academic_document_submissions';
begin
  if to_regclass('public.' || tbl) is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_FAIL: academic_document_submissions missing despite requirements table; verify 20261023090000 applied completely.';
  end if;
  execute format(
    'alter table public.%I add column if not exists scope_id uuid references public.data_scopes (id)',
    tbl
  );
  execute format(
    'create index if not exists %I on public.%I (scope_id) where scope_id is not null',
    left(tbl || '_data_scope_idx', 63),
    tbl
  );
  execute format('drop trigger if exists %I on public.%I', left(tbl || '_scope_assign_guard', 63), tbl);
  execute format(
    'create trigger %I before insert or update or delete on public.%I for each row execute function public.operational_row_assign_and_guard_scope()',
    left(tbl || '_scope_assign_guard', 63),
    tbl
  );
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = tbl and c.relrowsecurity
  ) then
    execute format('drop policy if exists %I on public.%I', left(tbl || '_scope_guard', 63), tbl);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.operational_scope_visible(scope_id)) with check (public.operational_scope_visible(scope_id))',
      left(tbl || '_scope_guard', 63),
      tbl
    );
  end if;
end $$;
