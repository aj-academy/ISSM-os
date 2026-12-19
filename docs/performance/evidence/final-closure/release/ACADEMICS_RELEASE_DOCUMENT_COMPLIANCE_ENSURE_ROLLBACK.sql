-- Manual rollback for 20261212162000_academics_document_compliance_ensure.sql
-- Developer: NIKHILESH | Production FORBIDDEN without explicit authorization
--
-- PRODUCTION SAFETY (PR #426 P0 correction):
--   Restores pre-existing Production definitions. Does NOT drop permanently:
--     * academic_document_submissions_scope_guard
--     * academic_document_submissions_scope_assign_guard
--     * academic_documents_storage_path_kind(text)
--     * academic_documents_storage_submission_requirement_id(text)
--     * academic_documents_storage_submission_student_id(text)
--   Corrected forward (20261212162000) only asserts those objects and adjusts
--   EXECUTE ACLs — it does not CREATE missing policy/trigger (no presence/absence
--   ambiguity). Rollback therefore restores Production baseline bodies/ACLs and
--   re-asserts policy/trigger definitions that already existed before the ensure
--   migration (from 20261116220000 / 20261023090000 / 20261119110000).
--   Restores isolation-era academic_documents_storage_can_access from
--   20261119110000 (Production MD5 5abb0f0f632e4961ed8a851200ac22fa).
--   Restores path helpers from 20261023090000 (Production MD5s):
--     path_kind 9f96975757be959dac317bcfed0b6eba
--     requirement_id bac8638dcfcc2deba687776c0bc85d62
--     student_id 652e231d10c471934d279b9399633862
--   Preserves owner postgres + EXECUTE for authenticated and service_role.
-- Does NOT drop academic_document_* tables (use DOCUMENT_COMPLIANCE_ROLLBACK.sql).

-- -----------------------------------------------------------------------------
-- 1) Restore isolation-era storage access (verbatim 20261119110000)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 2) Restore path helpers (CREATE OR REPLACE — never DROP)
--    Verbatim from 20261023090000_academic_student_document_compliance.sql
-- -----------------------------------------------------------------------------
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

alter function public.academic_documents_storage_path_kind(text) owner to postgres;
revoke all on function public.academic_documents_storage_path_kind(text)
  from public, anon;
grant execute on function public.academic_documents_storage_path_kind(text)
  to authenticated, service_role;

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

alter function public.academic_documents_storage_submission_requirement_id(text) owner to postgres;
alter function public.academic_documents_storage_submission_student_id(text) owner to postgres;
revoke all on function public.academic_documents_storage_submission_requirement_id(text)
  from public, anon;
revoke all on function public.academic_documents_storage_submission_student_id(text)
  from public, anon;
grant execute on function public.academic_documents_storage_submission_requirement_id(text)
  to authenticated, service_role;
grant execute on function public.academic_documents_storage_submission_student_id(text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3) Re-assert Production baseline submissions scope policy / trigger
--    Forward does not create these; they pre-existed via 20261116220000.
--    Rollback restores definitions in place (never leaves them absent).
-- -----------------------------------------------------------------------------
do $$
declare
  tbl text := 'academic_document_submissions';
  v_policy text := 'academic_document_submissions_scope_guard';
  v_trigger text := 'academic_document_submissions_scope_assign_guard';
begin
  if to_regclass('public.' || tbl) is null then
    raise notice 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK: academic_document_submissions missing; skip scope restore';
    return;
  end if;

  if to_regprocedure('public.operational_scope_visible(uuid)') is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK_ABORT: operational_scope_visible(uuid) missing';
  end if;
  if to_regprocedure('public.operational_row_assign_and_guard_scope()') is null then
    raise exception 'ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK_ABORT: operational_row_assign_and_guard_scope() missing';
  end if;

  -- scope_id column / index already existed before ensure; keep them.
  execute format(
    'alter table public.%I add column if not exists scope_id uuid references public.data_scopes (id)',
    tbl
  );
  execute format(
    'create index if not exists %I on public.%I (scope_id) where scope_id is not null',
    left(tbl || '_data_scope_idx', 63),
    tbl
  );

  execute format('drop trigger if exists %I on public.%I', v_trigger, tbl);
  execute format(
    'create trigger %I before insert or update or delete on public.%I for each row execute function public.operational_row_assign_and_guard_scope()',
    v_trigger,
    tbl
  );

  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = tbl and c.relrowsecurity
  ) then
    execute format('drop policy if exists %I on public.%I', v_policy, tbl);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.operational_scope_visible(scope_id)) with check (public.operational_scope_visible(scope_id))',
      v_policy,
      tbl
    );
  end if;
end $$;

-- Compliance helper EXECUTE privileges (restore authenticated + service_role)
do $$
begin
  if to_regprocedure('public.academic_document_requirement_matches_student(uuid,uuid)') is not null then
    execute 'grant execute on function public.academic_document_requirement_matches_student(uuid, uuid) to authenticated, service_role';
  end if;
  if to_regprocedure('public.academic_compliance_can_review_student(uuid)') is not null then
    execute 'grant execute on function public.academic_compliance_can_review_student(uuid) to authenticated, service_role';
  end if;
  if to_regprocedure('public.academic_compliance_coordinator_can_review_student(uuid)') is not null then
    execute 'grant execute on function public.academic_compliance_coordinator_can_review_student(uuid) to authenticated, service_role';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Post-rollback integrity notices (operator compares to Production baselines)
do $$
declare
  v_access_md5 text;
  v_path_md5 text;
  v_req_md5 text;
  v_stu_md5 text;
begin
  if to_regprocedure('public.academic_documents_storage_can_access(text)') is not null then
    v_access_md5 := md5(pg_get_functiondef('public.academic_documents_storage_can_access(text)'::regprocedure));
    raise notice 'ROLLBACK_STORAGE_CAN_ACCESS_MD5=% (expected Production 5abb0f0f632e4961ed8a851200ac22fa)', v_access_md5;
  end if;
  if to_regprocedure('public.academic_documents_storage_path_kind(text)') is not null then
    v_path_md5 := md5(pg_get_functiondef('public.academic_documents_storage_path_kind(text)'::regprocedure));
    raise notice 'ROLLBACK_PATH_KIND_MD5=% (expected Production 9f96975757be959dac317bcfed0b6eba)', v_path_md5;
  end if;
  if to_regprocedure('public.academic_documents_storage_submission_requirement_id(text)') is not null then
    v_req_md5 := md5(pg_get_functiondef('public.academic_documents_storage_submission_requirement_id(text)'::regprocedure));
    raise notice 'ROLLBACK_REQ_ID_MD5=% (expected Production bac8638dcfcc2deba687776c0bc85d62)', v_req_md5;
  end if;
  if to_regprocedure('public.academic_documents_storage_submission_student_id(text)') is not null then
    v_stu_md5 := md5(pg_get_functiondef('public.academic_documents_storage_submission_student_id(text)'::regprocedure));
    raise notice 'ROLLBACK_STUDENT_ID_MD5=% (expected Production 652e231d10c471934d279b9399633862)', v_stu_md5;
  end if;
end $$;
