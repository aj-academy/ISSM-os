-- Manual rollback for 20261212162000_academics_document_compliance_ensure.sql
-- Developer: NIKHILESH | Production FORBIDDEN without explicit authorization
-- Restores isolation-era academic_documents_storage_can_access (20261119110000)
-- and drops compliance-only path helpers introduced/reaffirmed by the ensure migration.
-- Does NOT drop academic_document_* tables (use DOCUMENT_COMPLIANCE_ROLLBACK.sql).

drop policy if exists academic_document_submissions_scope_guard
  on public.academic_document_submissions;

-- Restore isolation post-M8 storage access (verbatim from 20261119110000)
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
grant execute on function public.academic_documents_storage_can_access(text) to authenticated;

drop function if exists public.academic_documents_storage_path_kind(text);
drop function if exists public.academic_documents_storage_submission_requirement_id(text);
drop function if exists public.academic_documents_storage_submission_student_id(text);
