-- Academics document compliance ensure (post-20261023 operational delta).
-- Does NOT recreate E4 tables/RPCs from 20261023090000 — apply those migrations first.
--
-- PRODUCTION SAFETY (PR #426 P0 correction — NIKHILESH):
--   * NEVER replace public.academic_documents_storage_can_access(text).
--     Production keeps the isolation-era SECURITY DEFINER body from
--     20261119110000_isolation_post_m8_rpc_and_storage_scope.sql
--     (live MD5 5abb0f0f632e4961ed8a851200ac22fa): auth.uid() gate,
--     safe UUID parsing, institution parity, REAL/TEST owner checks,
--     submission/repository operational scope checks, fail-closed authz.
--   * NEVER recreate Document Compliance's simplified SQL storage accessor
--     from 20261023090000 (security regression).
--   * Path helpers, submissions scope_guard policy, and scope_assign_guard
--     trigger must already exist; this migration asserts them and preserves
--     definitions (does not DROP/REPLACE/CREATE). Only EXECUTE ACLs and
--     compliance helper grants are idempotently ensured.
--   * Production MD5 is NOTICE-compared only. Abort requires missing isolation
--     security markers (not MD5 inequality), so fresh/QA environments that
--     already carry the isolation-era body may proceed even if MD5 drifts.
--   * QA databases that still have the simplified Document Compliance storage
--     accessor must run the separate reconciliation package first (not this
--     migration): docs/performance/evidence/final-closure/release/QA_STORAGE_CAN_ACCESS_ISOLATION_RECONCILE.sql
--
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

-- -----------------------------------------------------------------------------
-- Preserve isolation-era storage access + existing helpers / scope wiring
-- -----------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_md5 text;
  v_expected_md5 constant text := '5abb0f0f632e4961ed8a851200ac22fa';
  v_missing text[] := array[]::text[];
  v_sig text;
  v_required text[] := array[
    'public.academic_documents_storage_can_access(text)',
    'public.academic_documents_storage_path_kind(text)',
    'public.academic_documents_storage_submission_requirement_id(text)',
    'public.academic_documents_storage_submission_student_id(text)',
    'public.operational_scope_visible(uuid)',
    'public.operational_row_assign_and_guard_scope()'
  ];
  v_has_policy boolean;
  v_has_trigger boolean;
begin
  foreach v_sig in array v_required loop
    if to_regprocedure(v_sig) is null then
      v_missing := array_append(v_missing, v_sig);
    end if;
  end loop;

  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: required helpers missing: %. Apply 20261023090000, 20261116220000, and 20261119110000 before 20261212162000. If QA still has the simplified storage accessor, run QA_STORAGE_CAN_ACCESS_ISOLATION_RECONCILE.sql first.',
      array_to_string(v_missing, ', ');
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'academic_document_submissions'
      and column_name = 'scope_id'
  ) then
    raise exception
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_document_submissions.scope_id missing; apply 20261116220000_operational_scope_guard.sql first.';
  end if;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_document_submissions'
      and policyname = 'academic_document_submissions_scope_guard'
  ) into v_has_policy;

  if not v_has_policy then
    raise exception
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_document_submissions_scope_guard missing; apply 20261116220000_operational_scope_guard.sql first. This migration does not create the policy (avoids rollback presence/absence ambiguity).';
  end if;

  select exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'academic_document_submissions'
      and t.tgname = 'academic_document_submissions_scope_assign_guard'
      and not t.tgisinternal
  ) into v_has_trigger;

  if not v_has_trigger then
    raise exception
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_document_submissions_scope_assign_guard missing; apply 20261116220000_operational_scope_guard.sql first. This migration does not create the trigger (avoids rollback presence/absence ambiguity).';
  end if;

  v_def := pg_get_functiondef('public.academic_documents_storage_can_access(text)'::regprocedure);
  v_md5 := md5(v_def);

  -- Fail closed if the simplified Document Compliance body (or any non-isolation
  -- variant) is present. Isolation markers are mandatory.
  -- NOTE: exact Production MD5 inequality alone does NOT abort (NOTICE only), so
  -- valid isolation-era bodies in QA/fresh DBs are not blocked by checksum drift.
  if position('auth.uid()' in v_def) = 0
     or position('safe_uuid_or_null' in v_def) = 0
     or position('user_id_data_class_visible' in v_def) = 0
     or position('operational_scope_visible' in v_def) = 0
     or position('language plpgsql' in lower(v_def)) = 0 then
    raise exception
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT: academic_documents_storage_can_access(text) is not the isolation-hardened implementation (missing auth.uid / safe_uuid_or_null / user_id_data_class_visible / operational_scope_visible / plpgsql). Refusing to proceed. Expected Production MD5 %, observed %. On QA, run QA_STORAGE_CAN_ACCESS_ISOLATION_RECONCILE.sql before retrying; on Production restore from 20261119110000.',
      v_expected_md5,
      v_md5;
  end if;

  if v_md5 is distinct from v_expected_md5 then
    raise notice
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_NOTICE: storage_can_access MD5 drift (expected Production %, observed %). Isolation markers present; definition left untouched — migration continues.',
      v_expected_md5,
      v_md5;
  else
    raise notice
      'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_OK: storage_can_access matches Production isolation MD5 %',
      v_expected_md5;
  end if;

  -- Snapshot path-helper hashes for operator audit (Production baselines).
  raise notice 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_PATH_KIND_MD5=% (Production baseline 9f96975757be959dac317bcfed0b6eba)',
    md5(pg_get_functiondef('public.academic_documents_storage_path_kind(text)'::regprocedure));
  raise notice 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_REQ_ID_MD5=% (Production baseline bac8638dcfcc2deba687776c0bc85d62)',
    md5(pg_get_functiondef('public.academic_documents_storage_submission_requirement_id(text)'::regprocedure));
  raise notice 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_STUDENT_ID_MD5=% (Production baseline 652e231d10c471934d279b9399633862)',
    md5(pg_get_functiondef('public.academic_documents_storage_submission_student_id(text)'::regprocedure));
end $$;

-- Preserve EXECUTE privileges originally present on Production
-- (owner postgres; authenticated + service_role; deny public/anon).
-- Does not replace function bodies.
alter function public.academic_documents_storage_can_access(text) owner to postgres;
revoke all on function public.academic_documents_storage_can_access(text)
  from public, anon;
grant execute on function public.academic_documents_storage_can_access(text)
  to authenticated, service_role;

alter function public.academic_documents_storage_path_kind(text) owner to postgres;
revoke all on function public.academic_documents_storage_path_kind(text)
  from public, anon;
grant execute on function public.academic_documents_storage_path_kind(text)
  to authenticated, service_role;

alter function public.academic_documents_storage_submission_requirement_id(text) owner to postgres;
revoke all on function public.academic_documents_storage_submission_requirement_id(text)
  from public, anon;
grant execute on function public.academic_documents_storage_submission_requirement_id(text)
  to authenticated, service_role;

alter function public.academic_documents_storage_submission_student_id(text) owner to postgres;
revoke all on function public.academic_documents_storage_submission_student_id(text)
  from public, anon;
grant execute on function public.academic_documents_storage_submission_student_id(text)
  to authenticated, service_role;

-- Compliance helper EXECUTE grants (idempotent; matches 20261023093000 + service_role)
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated, service_role;

grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated, service_role;

grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated, service_role;

notify pgrst, 'reload schema';
