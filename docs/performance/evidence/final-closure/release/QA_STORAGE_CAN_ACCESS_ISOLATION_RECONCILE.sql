-- =============================================================================
-- QA-ONLY — academic_documents_storage_can_access isolation reconciliation
-- Developer: NIKHILESH
-- Target QA: wfjfqrhrvfxhtehipnwv
-- Production ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
--
-- CONTEXT (PR #426):
-- Permanent QA install / DOCUMENT_COMPLIANCE_FORWARD may have replaced the
-- isolation-era storage accessor with the simplified 20261023090000 SQL body.
-- Migration 20261212162000 intentionally ABORTS when isolation markers are
-- missing. This package restores the Production-compatible isolation body from
-- 20261119110000 BEFORE applying 20261212162000 on QA.
--
-- STATUS: PREPARED — DO NOT EXECUTE without explicit NIKHILESH QA authorization.
-- Does not modify Production. Does not change permanent QA install SQL files.
-- =============================================================================

-- 0) Identity guard (operator confirms QA dashboard / DB)
select
  current_database() as database_name,
  current_user as db_user,
  now() as probed_at_utc,
  'wfjfqrhrvfxhtehipnwv' as expected_qa_project_ref;

-- 1) READ-ONLY diagnosis
do $$
declare
  v_def text;
  v_md5 text;
begin
  if to_regprocedure('public.academic_documents_storage_can_access(text)') is null then
    raise notice 'QA_RECONCILE_DIAG: academic_documents_storage_can_access(text) MISSING';
    return;
  end if;
  v_def := pg_get_functiondef('public.academic_documents_storage_can_access(text)'::regprocedure);
  v_md5 := md5(v_def);
  raise notice 'QA_RECONCILE_DIAG: md5=%', v_md5;
  raise notice 'QA_RECONCILE_DIAG: has_auth_uid=%', (position('auth.uid()' in v_def) > 0);
  raise notice 'QA_RECONCILE_DIAG: has_safe_uuid=%', (position('safe_uuid_or_null' in v_def) > 0);
  raise notice 'QA_RECONCILE_DIAG: has_data_class=%', (position('user_id_data_class_visible' in v_def) > 0);
  raise notice 'QA_RECONCILE_DIAG: has_scope=%', (position('operational_scope_visible' in v_def) > 0);
  raise notice 'QA_RECONCILE_DIAG: is_plpgsql=%', (position('language plpgsql' in lower(v_def)) > 0);
  raise notice 'QA_RECONCILE_DIAG: production_expected_md5=5abb0f0f632e4961ed8a851200ac22fa';
end $$;

-- =============================================================================
-- 2) FORWARD RECONCILE (execute only after explicit QA authorization)
--    Restores isolation-era body + ACLs. Path helpers / scope policy untouched.
-- =============================================================================

create or replace function public.academic_documents_storage_can_access(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_segment2 text := nullif(split_part(object_name, '/', 2), '');
  v_kind text := case
    when split_part(object_name, '/', 2) = 'submissions' then 'SUBMISSION'
    when split_part(object_name, '/', 2) in ('STUDENT', 'FACULTY') then 'REPOSITORY'
    else 'UNKNOWN'
  end;
  v_owner_type text;
  v_owner_profile_id uuid;
  v_owner_user_id uuid;
  v_req_id uuid;
  v_student_profile_id uuid;
  v_doc_found boolean := false;
  v_doc_scope uuid;
  v_sub_found boolean := false;
  v_sub_scope uuid;
  v_role_ok boolean := false;
  v_review_ok boolean := false;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or v_inst is null
     or v_obj_inst is distinct from v_inst then
    return false;
  end if;

  if v_kind = 'SUBMISSION' then
    v_req_id := public.safe_uuid_or_null(split_part(object_name, '/', 3));
    v_student_profile_id := public.safe_uuid_or_null(split_part(object_name, '/', 4));
    if v_student_profile_id is null then
      return false;
    end if;

    select sp.user_id into v_owner_user_id
    from public.student_profiles sp
    where sp.id = v_student_profile_id
      and sp.institution_id = v_inst;
    if not found then
      return false;
    end if;

    if not (
      v_owner_user_id = auth.uid()
      or (
        (v_owner_user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(v_owner_user_id)
      )
    ) then
      return false;
    end if;

    if to_regclass('public.academic_document_submissions') is not null then
      execute $q$
        select true, s.scope_id
        from public.academic_document_submissions s
        where s.storage_path = $1
          and s.institution_id = $2
        limit 1
      $q$ into v_sub_found, v_sub_scope using object_name, v_inst;

      if coalesce(v_sub_found, false) and not public.operational_scope_visible(v_sub_scope) then
        return false;
      end if;
    end if;

    if public.is_academic_admin()
       or v_student_profile_id = public.current_student_profile_id() then
      return true;
    end if;

    if to_regprocedure('public.academic_compliance_can_review_student(uuid)') is not null then
      execute 'select public.academic_compliance_can_review_student($1)'
        into v_review_ok using v_student_profile_id;
      return coalesce(v_review_ok, false);
    end if;

    return false;
  elsif v_kind = 'REPOSITORY' then
    v_owner_type := v_segment2;
    v_owner_profile_id := public.safe_uuid_or_null(split_part(object_name, '/', 3));
    if v_owner_profile_id is null then
      return false;
    end if;

    if v_owner_type = 'STUDENT' then
      select sp.user_id into v_owner_user_id
      from public.student_profiles sp
      where sp.id = v_owner_profile_id
        and sp.institution_id = v_inst;
    elsif v_owner_type = 'FACULTY' then
      select fp.user_id into v_owner_user_id
      from public.faculty_profiles fp
      where fp.id = v_owner_profile_id
        and fp.institution_id = v_inst;
    else
      return false;
    end if;

    if not found then
      return false;
    end if;

    if not (
      v_owner_user_id = auth.uid()
      or (
        (v_owner_user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(v_owner_user_id)
      )
    ) then
      return false;
    end if;

    select true, d.scope_id
      into v_doc_found, v_doc_scope
    from public.academic_documents d
    where d.storage_path = object_name
      and d.institution_id = v_inst
    limit 1;

    if coalesce(v_doc_found, false) and not public.operational_scope_visible(v_doc_scope) then
      return false;
    end if;

    if public.is_academic_admin()
       or (v_owner_type = 'STUDENT' and v_owner_profile_id = public.current_student_profile_id())
       or (v_owner_type = 'FACULTY' and v_owner_profile_id = public.current_faculty_profile_id()) then
      return true;
    end if;

    if to_regprocedure('public.academic_documents_coordinator_can_access_owner(text,uuid)') is not null then
      execute 'select public.academic_documents_coordinator_can_access_owner($1, $2)'
        into v_role_ok using v_owner_type, v_owner_profile_id;
      return coalesce(v_role_ok, false);
    end if;

    return public.is_faculty_coordinator();
  end if;

  return false;
end;
$$;

alter function public.academic_documents_storage_can_access(text) owner to postgres;
revoke all on function public.academic_documents_storage_can_access(text) from public, anon;
grant execute on function public.academic_documents_storage_can_access(text)
  to authenticated, service_role;

notify pgrst, 'reload schema';

-- 3) Post-reconcile validation (READ notices)
do $$
declare
  v_def text;
  v_md5 text;
begin
  v_def := pg_get_functiondef('public.academic_documents_storage_can_access(text)'::regprocedure);
  v_md5 := md5(v_def);
  if position('auth.uid()' in v_def) = 0
     or position('safe_uuid_or_null' in v_def) = 0
     or position('user_id_data_class_visible' in v_def) = 0
     or position('operational_scope_visible' in v_def) = 0
     or position('language plpgsql' in lower(v_def)) = 0 then
    raise exception 'QA_RECONCILE_FAIL: isolation markers still missing after restore (md5=%)', v_md5;
  end if;
  raise notice 'QA_RECONCILE_OK: isolation markers present; md5=% (Production baseline 5abb0f0f632e4961ed8a851200ac22fa)', v_md5;
  raise notice 'QA_RECONCILE_NEXT: re-attempt supabase migration 20261212162000 on QA only after this reconcile PASS';
end $$;
