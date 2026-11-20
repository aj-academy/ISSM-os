-- Forward-only Post-Migration-8 isolation hardening for Storage buckets and
-- SECURITY DEFINER RPCs that read operational tables (scope_id) and/or identities.
--
-- Requires 20261116220000_operational_scope_guard.sql (operational_scope_visible)
-- and 20261119100000_isolation_pre_m8_rls_and_attendance_lock.sql.
--
-- Covers:
--   1. Storage helpers + all 12 storage.objects policies across all 5 buckets:
--      admission-documents, admission-met-monitoring, academic-documents,
--      placement-documents, institution-email-attachments.
--   2. Vulnerable Placement staff SECURITY DEFINER RPCs (13 functions).
--   3. Student self-service Placement SECURITY DEFINER RPCs (6 functions).
--   4. Academic / Faculty / Admissions SECURITY DEFINER RPCs (4 functions).
--   5. Admissions & Data Protection deleted-leads / deletion-request RPCs (9 functions).
--
-- Do NOT execute against QA or Production without explicit owner approval.

do $$
begin
  if to_regprocedure('public.operational_scope_visible(uuid)') is null
     or to_regprocedure('public.actor_belongs_to_scope(uuid)') is null
     or to_regprocedure('public.user_id_data_class_visible(uuid)') is null then
    raise exception '20261119110000 requires Migration 8 (20261116220000) and data_class helpers';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'placement_drives' and column_name = 'scope_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'admission_leads' and column_name = 'scope_id'
  ) then
    raise exception '20261119110000 requires operational scope_id columns from 20261116220000';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Helper primitives for safe path parsing & cross-institution GSA checks
-- ---------------------------------------------------------------------------
create or replace function public.safe_uuid_or_null(raw text)
returns uuid
language sql
immutable
as $$
  select case
    when raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then raw::uuid
    else null::uuid
  end;
$$;

revoke all on function public.safe_uuid_or_null(text) from public, anon;
grant execute on function public.safe_uuid_or_null(text) to authenticated;

create or replace function public.cross_inst_scope_visible_for_gsa(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    public.current_app_user_is_active()
    and case
      when target_scope is null then
        coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
      else exists (
        select 1
        from public.data_scopes s
        where s.id = target_scope
          and (
            (
              s.kind = 'TEST'
              and coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'TEST'
              and s.institution_id = public.current_app_user_institution_id()
              and public.actor_belongs_to_scope(target_scope)
            )
            or (
              s.kind = 'REAL'
              and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
            )
          )
      )
    end;
$$;

alter function public.cross_inst_scope_visible_for_gsa(uuid) owner to postgres;
revoke all on function public.cross_inst_scope_visible_for_gsa(uuid) from public, anon;
grant execute on function public.cross_inst_scope_visible_for_gsa(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Storage access helpers + all 12 storage.objects policies (5 buckets)
-- ---------------------------------------------------------------------------

-- 2A. academic-documents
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

-- 2B. placement-documents
create or replace function public.placement_documents_storage_can_manage(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_target_id uuid := public.safe_uuid_or_null(split_part(object_name, '/', 3));
  v_doc_found boolean := false;
  v_doc_scope uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or not public.is_placement_operator()
     or v_inst is null
     or v_obj_inst is distinct from v_inst
     or v_target_id is null then
    return false;
  end if;

  if public.placement_documents_storage_path_is_jd(object_name) then
    return exists (
      select 1
      from public.placement_drives d
      where d.id = v_target_id
        and d.institution_id = v_inst
        and public.operational_scope_visible(d.scope_id)
    );
  end if;

  if public.placement_documents_storage_path_is_offer_letter(object_name) then
    if not exists (
      select 1
      from public.placement_offers o
      where o.id = v_target_id
        and o.institution_id = v_inst
        and public.operational_scope_visible(o.scope_id)
    ) then
      return false;
    end if;

    if to_regclass('public.placement_offer_letter_documents') is not null then
      select true, doc.scope_id
        into v_doc_found, v_doc_scope
      from public.placement_offer_letter_documents doc
      where doc.storage_path = object_name
        and doc.institution_id = v_inst
      limit 1;
      if coalesce(v_doc_found, false) and not public.operational_scope_visible(v_doc_scope) then
        return false;
      end if;
    end if;

    return true;
  end if;

  return false;
end;
$$;

alter function public.placement_documents_storage_can_manage(text) owner to postgres;
revoke all on function public.placement_documents_storage_can_manage(text) from public, anon;
grant execute on function public.placement_documents_storage_can_manage(text) to authenticated;

-- 2C. admission-documents
create or replace function public.admission_documents_storage_can_access(
  object_name text,
  p_write boolean default false
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_segment2 text := split_part(object_name, '/', 2);
  v_app_id uuid := public.safe_uuid_or_null(split_part(object_name, '/', 3));
  v_doc_found boolean := false;
  v_doc_scope uuid;
  v_doc_app_id uuid;
  v_app_found boolean := false;
  v_app_scope uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or v_inst is null
     or v_obj_inst is distinct from v_inst then
    return false;
  end if;

  if p_write then
    if not public.is_admissions_documents_uploader() then
      return false;
    end if;
  else
    if not public.is_admissions_documents_reader() then
      return false;
    end if;
  end if;

  select true, doc.scope_id, doc.application_id
    into v_doc_found, v_doc_scope, v_doc_app_id
  from public.admission_application_documents doc
  where doc.storage_path = object_name
    and doc.institution_id = v_inst
  limit 1;

  if coalesce(v_doc_found, false) then
    if not public.operational_scope_visible(v_doc_scope) then
      return false;
    end if;
    if v_doc_app_id is not null then
      select a.scope_id into v_app_scope
      from public.admission_applications a
      where a.id = v_doc_app_id
        and a.institution_id = v_inst;
      if found and not public.operational_scope_visible(v_app_scope) then
        return false;
      end if;
    end if;
    return true;
  end if;

  if v_segment2 = 'applications' and v_app_id is not null then
    select true, a.scope_id
      into v_app_found, v_app_scope
    from public.admission_applications a
    where a.id = v_app_id
      and a.institution_id = v_inst
    limit 1;
    if not coalesce(v_app_found, false) then
      return false;
    end if;
    return public.operational_scope_visible(v_app_scope);
  end if;

  -- Legacy / orphan paths with no matching metadata row cannot be accessed or written by TEST actors.
  if p_write then
    return false;
  end if;
  return coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST';
end;
$$;

alter function public.admission_documents_storage_can_access(text, boolean) owner to postgres;
revoke all on function public.admission_documents_storage_can_access(text, boolean) from public, anon;
grant execute on function public.admission_documents_storage_can_access(text, boolean) to authenticated;

-- 2D. admission-met-monitoring
create or replace function public.admission_met_monitoring_storage_can_select(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_attempt_id uuid := public.safe_uuid_or_null(split_part(object_name, '/', 2));
  v_snap_attempt_id uuid;
  v_attempt_found boolean := false;
  v_attempt_scope uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or not public.admissions_can_view_assessment_monitoring_snapshots()
     or v_inst is null
     or v_obj_inst is distinct from v_inst then
    return false;
  end if;

  if to_regclass('public.admission_met_monitoring_snapshots') is not null then
    select s.attempt_id into v_snap_attempt_id
    from public.admission_met_monitoring_snapshots s
    where s.storage_object_key = object_name
      and s.institution_id = v_inst
    limit 1;
    if v_snap_attempt_id is not null then
      v_attempt_id := v_snap_attempt_id;
    end if;
  end if;

  if v_attempt_id is not null then
    select true, att.scope_id
      into v_attempt_found, v_attempt_scope
    from public.admission_met_attempts att
    where att.id = v_attempt_id
      and att.institution_id = v_inst
    limit 1;
    if coalesce(v_attempt_found, false) then
      return public.operational_scope_visible(v_attempt_scope);
    end if;
  end if;

  -- Legacy unmapped snapshot objects stay hidden from TEST sessions.
  return coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST';
end;
$$;

alter function public.admission_met_monitoring_storage_can_select(text) owner to postgres;
revoke all on function public.admission_met_monitoring_storage_can_select(text) from public, anon;
grant execute on function public.admission_met_monitoring_storage_can_select(text) to authenticated;

-- 2E. institution-email-attachments
create or replace function public.institution_email_attachments_storage_can_access(
  object_name text,
  p_write boolean default false
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_draft_id uuid := public.safe_uuid_or_null(split_part(object_name, '/', 2));
  v_draft public.institution_email_drafts%rowtype;
  v_att_draft_id uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or v_inst is null
     or v_obj_inst is distinct from v_inst then
    return false;
  end if;

  if v_draft_id is null and to_regclass('public.institution_email_attachments') is not null then
    select a.draft_id into v_att_draft_id
    from public.institution_email_attachments a
    where a.storage_path = object_name
      and a.institution_id = v_inst
    limit 1;
    v_draft_id := v_att_draft_id;
  end if;

  if v_draft_id is null then
    return false;
  end if;

  select * into v_draft
  from public.institution_email_drafts d
  where d.id = v_draft_id
    and d.institution_id = v_inst;
  if not found then
    return false;
  end if;

  if not public.operational_scope_visible(v_draft.scope_id) then
    return false;
  end if;

  if p_write then
    return v_draft.created_by_user_id = auth.uid()
       and v_draft.status = 'OPEN';
  end if;

  return v_draft.created_by_user_id = auth.uid()
     or public.is_admissions_lead_ops_manager();
end;
$$;

alter function public.institution_email_attachments_storage_can_access(text, boolean) owner to postgres;
revoke all on function public.institution_email_attachments_storage_can_access(text, boolean) from public, anon;
grant execute on function public.institution_email_attachments_storage_can_access(text, boolean) to authenticated;

-- Replace all 12 storage.objects policies across all 5 private buckets
drop policy if exists admission_documents_storage_select on storage.objects;
create policy admission_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and public.admission_documents_storage_can_access(name, false)
  );

drop policy if exists admission_documents_storage_insert on storage.objects;
create policy admission_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and public.admission_documents_storage_can_access(name, true)
  );

drop policy if exists admission_documents_storage_update on storage.objects;
create policy admission_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'admission-documents'
    and public.admission_documents_storage_can_access(name, true)
  )
  with check (
    bucket_id = 'admission-documents'
    and public.admission_documents_storage_can_access(name, true)
  );

drop policy if exists admission_met_monitoring_storage_select on storage.objects;
create policy admission_met_monitoring_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admission-met-monitoring'
    and public.admission_met_monitoring_storage_can_select(name)
  );

drop policy if exists academic_documents_storage_select on storage.objects;
create policy academic_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

drop policy if exists academic_documents_storage_insert on storage.objects;
create policy academic_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

drop policy if exists academic_documents_storage_update on storage.objects;
create policy academic_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  )
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

drop policy if exists placement_documents_storage_select on storage.objects;
create policy placement_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

drop policy if exists placement_documents_storage_insert on storage.objects;
create policy placement_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

drop policy if exists placement_documents_storage_update on storage.objects;
create policy placement_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  )
  with check (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

drop policy if exists institution_email_attachments_storage_select on storage.objects;
create policy institution_email_attachments_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'institution-email-attachments'
    and public.institution_email_attachments_storage_can_access(name, false)
  );

drop policy if exists institution_email_attachments_storage_insert on storage.objects;
create policy institution_email_attachments_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'institution-email-attachments'
    and public.institution_email_attachments_storage_can_access(name, true)
  );

-- ---------------------------------------------------------------------------
-- 3. Vulnerable Placement staff SECURITY DEFINER RPCs (13 functions)
-- ---------------------------------------------------------------------------
create or replace function public.list_placement_academic_student_identities()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'full_name')
    from (
      select jsonb_build_object(
        'student_id', i.id,
        'full_name', sp.full_name,
        'register_number', sp.register_number,
        'official_email', sp.official_email,
        'institution_short_name', inst.short_name,
        'campus', q.campus,
        'record_kind', 'academic'
      ) as row_data
      from public.placement_student_identities i
      join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      join public.institutions inst on inst.id = sp.institution_id
      left join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
       and public.operational_scope_visible(q.scope_id)
      where i.institution_id = v_inst
        and sp.status = 'ACTIVE'
        and public.operational_scope_visible(i.scope_id)
        and (
          (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
      union all
      select jsonb_build_object(
        'student_id', i.id,
        'full_name', q.full_name,
        'register_number', '',
        'official_email', '',
        'institution_short_name', '',
        'campus', q.campus,
        'record_kind', 'placement'
      )
      from public.placement_student_identities i
      join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
       and q.institution_id = i.institution_id
      where i.institution_id = v_inst
        and i.student_profile_id is null
        and public.operational_scope_visible(i.scope_id)
        and public.operational_scope_visible(q.scope_id)
    ) rows
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_academic_student_identities() from public, anon;
grant execute on function public.list_placement_academic_student_identities() to authenticated;

create or replace function public.list_placement_candidate_pool(p_drive_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_version integer;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null then
    return '[]'::jsonb;
  end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then
    return '[]'::jsonb;
  end if;
  select g.rule_version into v_version
  from public.placement_eligibility_generations g
  where g.drive_id = p_drive_id
    and g.institution_id = v_inst
    and public.operational_scope_visible(g.scope_id)
  order by g.rule_version desc
  limit 1;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', pool.student_id,
      'register_number', pool.register_number,
      'full_name', pool.full_name,
      'programme_name', pool.programme_name
    ) order by pool.full_name, pool.register_number)
    from (
      select
        s.student_id,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name,
        pr.name as programme_name
      from public.placement_eligibility_snapshots s
      join public.placement_student_identities i
        on i.id = s.student_id and i.institution_id = s.institution_id
      left join public.student_profiles sp on sp.id = i.student_profile_id
      left join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
       and public.operational_scope_visible(q.scope_id)
      left join public.programmes pr
        on pr.id = case
          when s.academic_snapshot->>'programme_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (s.academic_snapshot->>'programme_id')::uuid
          else null
        end
       and pr.institution_id = s.institution_id
      where s.drive_id = p_drive_id
        and s.institution_id = v_inst
        and s.eligible = true
        and v_version is not null
        and s.rule_version = v_version
        and public.operational_scope_visible(s.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
      union
      select
        inc.student_id,
        coalesce(sp.register_number, ''),
        coalesce(sp.full_name, q.full_name, ''),
        (
          select pr2.name
          from public.student_academic_enrolments e
          join public.programmes pr2 on pr2.id = e.programme_id and pr2.institution_id = e.institution_id
          where e.student_profile_id = i.student_profile_id
            and e.institution_id = inc.institution_id
            and e.status = 'ACTIVE'
            and public.operational_scope_visible(e.scope_id)
          order by e.updated_at desc nulls last
          limit 1
        )
      from public.placement_candidate_inclusions inc
      join public.placement_student_identities i
        on i.id = inc.student_id and i.institution_id = inc.institution_id
      left join public.student_profiles sp on sp.id = i.student_profile_id
      left join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
       and public.operational_scope_visible(q.scope_id)
      where inc.drive_id = p_drive_id
        and inc.institution_id = v_inst
        and public.operational_scope_visible(inc.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
        and not exists (
          select 1 from public.placement_eligibility_snapshots s2
          where s2.drive_id = inc.drive_id
            and s2.institution_id = inc.institution_id
            and s2.student_id = inc.student_id
            and s2.eligible = true
            and v_version is not null
            and s2.rule_version = v_version
            and public.operational_scope_visible(s2.scope_id)
        )
    ) pool
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_candidate_pool(uuid) from public, anon;
grant execute on function public.list_placement_candidate_pool(uuid) to authenticated;

create or replace function public.list_placement_drive_outcome_roster(p_drive_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();

  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then
    raise exception 'PLACEMENT_ROSTER_DRIVE_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.full_name, x.register_number)
    from (
      select
        reg.id                          as registration_id,
        reg.student_id,
        reg.drive_id,
        d.company_id,
        c.company_name,
        d.title                         as drive_title,
        coalesce(nullif(btrim(d.title), ''), 'Drive') as hiring_role,
        coalesce(nullif(btrim(sp.full_name), ''), nullif(btrim(q.full_name), ''), '—') as full_name,
        coalesce(nullif(btrim(sp.register_number), ''), '—') as register_number,
        coalesce(q.specialization, q.campus) as department,
        q.campus,
        q.specialization,
        r.id                            as final_selection_result_id,
        r.status                        as final_result_status,
        h.status                        as final_selection_header_status,
        (
          r.status = 'SELECTED'
          and h.status in ('PUBLISHED', 'CLOSED')
        )                               as is_actionable,
        o.id                            as offer_id,
        o.status                        as offer_status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.staff_remarks,
        o.student_decision_at,
        o.decline_reason_code,
        o.decline_reason_text,
        o.decision_confirmation_source,
        o.decision_confirmation_reference,
        o.decision_notes,
        o.published_at,
        o.offer_letter_received_at,
        o.offer_letter_received_by,
        o.offer_letter_storage_bucket,
        o.offer_letter_storage_path,
        o.offer_letter_file_name,
        o.offer_letter_mime_type,
        o.offer_letter_size_bytes,
        o.offer_letter_uploaded_at,
        o.offer_letter_uploaded_by,
        j.id                            as joining_id,
        j.status                        as joining_status,
        j.actual_joining_date,
        j.joining_reference,
        j.remarks                       as joining_remarks,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.finalized_at
      from public.placement_registrations reg
      join public.placement_drives d
        on d.id = reg.drive_id
       and d.institution_id = v_inst
       and public.operational_scope_visible(d.scope_id)
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = v_inst
       and public.operational_scope_visible(c.scope_id)
      join public.placement_student_identities i
        on i.id = reg.student_id
       and i.institution_id = v_inst
       and public.operational_scope_visible(i.scope_id)
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = v_inst
      left join lateral (
        select qq.full_name, qq.campus, qq.specialization
          from public.placement_student_qualifications qq
         where qq.placement_identity_id = reg.student_id
           and qq.institution_id = v_inst
           and public.operational_scope_visible(qq.scope_id)
         order by qq.updated_at desc
         limit 1
      ) q on true
      left join lateral (
        select hh.id, hh.status
          from public.placement_final_selections hh
         where hh.drive_id = reg.drive_id
           and hh.institution_id = v_inst
           and hh.status in ('PUBLISHED', 'CLOSED', 'DRAFT', 'RESULTS_DRAFT')
           and public.operational_scope_visible(hh.scope_id)
         order by case hh.status
           when 'PUBLISHED' then 0
           when 'CLOSED' then 1
           when 'RESULTS_DRAFT' then 2
           when 'DRAFT' then 3
           else 4
         end
         limit 1
      ) h on true
      left join public.placement_final_selection_results r
        on r.final_selection_id = h.id
       and r.student_id = reg.student_id
       and r.institution_id = v_inst
       and public.operational_scope_visible(r.scope_id)
      left join public.placement_offers o
        on o.final_selection_result_id = r.id
       and o.institution_id = v_inst
       and public.operational_scope_visible(o.scope_id)
      left join public.placement_joinings j
        on j.offer_id = o.id
       and j.institution_id = v_inst
       and public.operational_scope_visible(j.scope_id)
      where reg.drive_id = p_drive_id
        and reg.institution_id = v_inst
        and reg.status = 'REGISTERED'
        and public.operational_scope_visible(reg.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_drive_outcome_roster(uuid) from public, anon;
grant execute on function public.list_placement_drive_outcome_roster(uuid) to authenticated;

create or replace function public.list_placement_final_selection_pool(p_final_selection_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_header public.placement_final_selections%rowtype;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  select * into v_header
  from public.placement_final_selections fs
  where fs.id = p_final_selection_id
    and fs.institution_id = v_inst
    and public.operational_scope_visible(fs.scope_id);
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.placement_drives d
    where d.id = v_header.drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number, x.full_name)
    from (
      select
        a.student_id as candidate_id,
        a.student_id,
        null::uuid as stage_id,
        a.drive_id,
        latest.decision as p7_decision,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name,
        r.id as result_id,
        r.status as result_status,
        a.status as attendance_status,
        latest.display_name as latest_round_name,
        latest.decision as latest_round_decision,
        q.campus,
        q.specialization
      from public.placement_drive_attendance a
      join public.placement_student_identities i
        on i.id = a.student_id
       and i.institution_id = a.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      left join lateral (
        select qq.full_name, qq.campus, qq.specialization
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      left join lateral (
        select s.display_name, d.decision
        from public.placement_selection_candidates c
        join public.placement_selection_stages s
          on s.id = c.stage_id
         and s.institution_id = c.institution_id
        left join public.placement_selection_decisions d
          on d.candidate_id = c.id
         and d.stage_id = c.stage_id
         and d.student_id = c.student_id
         and d.institution_id = c.institution_id
         and public.operational_scope_visible(d.scope_id)
        where c.drive_id = a.drive_id
          and c.student_id = a.student_id
          and c.institution_id = a.institution_id
          and s.status <> 'CANCELLED'
          and public.operational_scope_visible(c.scope_id)
          and public.operational_scope_visible(s.scope_id)
        order by s.sequence_no desc
        limit 1
      ) latest on true
      left join public.placement_final_selection_results r
        on r.final_selection_id = v_header.id
       and r.student_id = a.student_id
       and r.institution_id = a.institution_id
       and public.operational_scope_visible(r.scope_id)
      where a.drive_id = v_header.drive_id
        and a.institution_id = v_inst
        and a.status = 'PRESENT'
        and public.operational_scope_visible(a.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_final_selection_pool(uuid) from public, anon;
grant execute on function public.list_placement_final_selection_pool(uuid) to authenticated;

create or replace function public.list_placement_final_selection_result_identifiers(p_final_selection_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  if not exists (
    select 1
    from public.placement_final_selections fs
    where fs.id = p_final_selection_id
      and fs.institution_id = v_inst
      and public.operational_scope_visible(fs.scope_id)
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        r.id as result_id,
        r.student_id,
        r.source_candidate_id as candidate_id,
        r.status,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.placement_student_identities i
        on i.id = r.student_id
       and i.institution_id = r.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      where r.final_selection_id = p_final_selection_id
        and r.institution_id = v_inst
        and public.operational_scope_visible(r.scope_id)
        and public.operational_scope_visible(fs.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_final_selection_result_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_final_selection_result_identifiers(uuid) to authenticated;

create or replace function public.list_placement_interview_appointment_identifiers(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_session public.placement_interview_sessions%rowtype;
begin
  v_inst := public.placement_interview_require_operator();

  if p_session_id is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  select s.*
    into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
    and public.operational_scope_visible(s.scope_id)
  for share;

  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.scheduled_start_at, x.appointment_id)
    from (
      select
        a.id as appointment_id,
        a.candidate_id,
        a.student_id,
        a.scheduled_start_at,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_candidates c
        on c.id = a.candidate_id
       and c.stage_id = a.stage_id
       and c.student_id = a.student_id
       and c.institution_id = a.institution_id
      join public.placement_student_identities i
        on i.id = c.student_id
       and i.institution_id = c.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      where a.session_id = v_session.id
        and a.institution_id = v_inst
        and s.institution_id = v_inst
        and public.operational_scope_visible(a.scope_id)
        and public.operational_scope_visible(s.scope_id)
        and public.operational_scope_visible(c.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_interview_appointment_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_interview_appointment_identifiers(uuid) to authenticated;

create or replace function public.list_placement_joinings_for_drive(p_drive_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_joining_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        j.id, j.offer_id, j.student_id, j.status,
        j.employee_id, j.joining_reference, j.remarks,
        j.actual_joining_date,
        j.not_joined_reason, j.not_joined_reason_text,
        j.finalized_at, j.finalized_by,
        j.correction_reason, j.corrected_at, j.corrected_by,
        j.created_at, j.updated_at, j.created_by, j.updated_by,
        o.expected_joining_date,
        coalesce(sp.register_number, '') as register_number, coalesce(sp.full_name, q.full_name, '') as full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_joinings j
      join public.placement_offers o
        on o.id = j.offer_id and o.institution_id = j.institution_id
      join public.placement_student_identities i
        on i.id = j.student_id
       and i.institution_id = j.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      join public.placement_drives d
        on d.id = j.drive_id and d.institution_id = j.institution_id
      join public.placement_companies c
        on c.id = j.company_id and c.institution_id = j.institution_id
      where j.drive_id = p_drive_id
        and j.institution_id = v_inst
        and public.operational_scope_visible(j.scope_id)
        and public.operational_scope_visible(o.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_joinings_for_drive(uuid) from public, anon;
grant execute on function public.list_placement_joinings_for_drive(uuid) to authenticated;

create or replace function public.list_placement_journey_student_displays(p_identity_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator()
    or p_identity_ids is null then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'identityId', i.id,
      'studentProfileId', i.student_profile_id,
      'name', coalesce(sp.full_name, q.full_name, ''),
      'campus', q.campus,
      'specialization', q.specialization,
      'email', sp.official_email,
      'mobile', sp.mobile,
      'registerNumber', coalesce(sp.register_number, '')
    ) order by coalesce(sp.full_name, q.full_name, ''))
    from public.placement_student_identities i
    left join public.student_profiles sp
      on sp.id = i.student_profile_id
     and sp.institution_id = i.institution_id
    left join lateral (
      select qq.full_name, qq.campus, qq.specialization
      from public.placement_student_qualifications qq
      where qq.placement_identity_id = i.id
        and qq.institution_id = i.institution_id
        and public.operational_scope_visible(qq.scope_id)
      order by qq.updated_at desc
      limit 1
    ) q on true
    where i.institution_id = v_inst
      and i.id = any(p_identity_ids)
      and public.operational_scope_visible(i.scope_id)
      and (
        sp.id is null
        or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(sp.user_id)
      )
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_journey_student_displays(uuid[]) from public, anon;
grant execute on function public.list_placement_journey_student_displays(uuid[]) to authenticated;

create or replace function public.list_placement_offer_identifiers(p_drive_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        o.id as offer_id,
        o.student_id,
        o.status,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_offers o
      join public.placement_student_identities i
        on i.id = o.student_id
       and i.institution_id = o.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      where o.drive_id = p_drive_id
        and o.institution_id = v_inst
        and public.operational_scope_visible(o.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_offer_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_offer_identifiers(uuid) to authenticated;

create or replace function public.list_placement_offers_for_drive(p_drive_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
  ) then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        o.id, o.final_selection_result_id, o.student_id, o.status,
        o.offered_role, o.offered_location, o.employment_type,
        o.currency, o.annual_ctc, o.fixed_compensation, o.variable_compensation, o.stipend,
        o.offer_date, o.acceptance_deadline, o.expected_joining_date, o.offer_letter_reference,
        o.decline_reason_code, o.decline_reason_text, o.student_decision_at,
        o.published_at, o.published_by,
        o.withdrawn_at, o.withdrawn_by, o.withdrawal_reason,
        o.correction_reason, o.corrected_at, o.corrected_by,
        o.staff_remarks,
        o.created_at, o.updated_at, o.created_by, o.updated_by,
        coalesce(sp.register_number, '') as register_number, coalesce(sp.full_name, q.full_name, '') as full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_offers o
      join public.placement_student_identities i
        on i.id = o.student_id
       and i.institution_id = o.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
          and public.operational_scope_visible(qq.scope_id)
        order by qq.updated_at desc
        limit 1
      ) q on true
      join public.placement_drives d
        on d.id = o.drive_id and d.institution_id = o.institution_id
      join public.placement_companies c
        on c.id = o.company_id and c.institution_id = o.institution_id
      where o.drive_id = p_drive_id
        and o.institution_id = v_inst
        and public.operational_scope_visible(o.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_offers_for_drive(uuid) from public, anon;
grant execute on function public.list_placement_offers_for_drive(uuid) to authenticated;

create or replace function public.list_placement_offers_joining_board(p_include_draft_cleared boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();

  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.full_name, x.company_name, x.drive_title)
    from (
      select
        r.id as final_selection_result_id,
        r.student_id,
        r.drive_id,
        r.status as final_result_status,
        h.status as final_selection_header_status,
        h.status in ('PUBLISHED','CLOSED') as is_actionable,
        d.company_id,
        c.company_name,
        d.title as drive_title,
        coalesce(nullif(btrim(r.selected_role), ''), d.title) as hiring_role,
        sp.register_number,
        sp.full_name,
        q.campus,
        q.specialization,
        o.id as offer_id,
        o.status as offer_status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.staff_remarks,
        o.student_decision_at,
        o.decline_reason_code,
        o.decline_reason_text,
        o.decision_confirmation_source,
        o.decision_confirmation_reference,
        o.decision_notes,
        o.published_at,
        j.id as joining_id,
        j.status as joining_status,
        j.actual_joining_date,
        j.joining_reference,
        j.remarks as joining_remarks,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.finalized_at
      from public.placement_final_selection_results r
      join public.placement_final_selections h
        on h.id = r.final_selection_id
       and h.institution_id = r.institution_id
      join public.placement_drives d
        on d.id = r.drive_id
       and d.institution_id = r.institution_id
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = r.institution_id
      join public.student_profiles sp
        on sp.id = r.student_id
       and sp.institution_id = r.institution_id
      left join public.placement_student_qualifications q
        on q.student_id = r.student_id
       and q.institution_id = r.institution_id
       and public.operational_scope_visible(q.scope_id)
      left join public.placement_offers o
        on o.final_selection_result_id = r.id
       and o.institution_id = r.institution_id
       and public.operational_scope_visible(o.scope_id)
      left join public.placement_joinings j
        on j.offer_id = o.id
       and j.institution_id = r.institution_id
       and public.operational_scope_visible(j.scope_id)
      where r.institution_id = v_inst
        and r.status = 'SELECTED'
        and public.operational_scope_visible(r.scope_id)
        and public.operational_scope_visible(h.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
        and (
          (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
        and (
          h.status in ('PUBLISHED','CLOSED')
          or (p_include_draft_cleared and h.status in ('DRAFT','RESULTS_DRAFT'))
        )
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_offers_joining_board(boolean) from public, anon;
grant execute on function public.list_placement_offers_joining_board(boolean) to authenticated;

create or replace function public.list_placement_student_dataset()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'name')
    from (
      select jsonb_build_object(
        'studentId', i.id,
        'name', coalesce(sp.full_name, q.full_name),
        'campus', q.campus,
        'year', q.study_year,
        'specialization', q.specialization,
        'section', q.section_name,
        'house', q.house,
        'mentorId', m.id,
        'mentorName', m.mentor_name,
        'mentorStatus', m.status,
        'tenthPercentage', q.tenth_percentage,
        'twelfthPercentage', q.twelfth_percentage,
        'ugDegree', q.ug_degree,
        'ugCollege', q.ug_college,
        'ugCgpa', q.ug_cgpa,
        'ugPercentage', q.ug_percentage,
        'mbaSemester1', q.mba_semester_1,
        'mbaSemester2', q.mba_semester_2,
        'mbaSemester3', q.mba_semester_3,
        'mbaSemester4', q.mba_semester_4
      ) as row_data
      from public.placement_student_qualifications q
      join public.placement_student_identities i
        on i.id = q.placement_identity_id
       and i.institution_id = q.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      left join public.placement_mentors m
        on m.id = q.mentor_id
       and m.institution_id = q.institution_id
       and public.operational_scope_visible(m.scope_id)
      where q.institution_id = v_inst
        and public.operational_scope_visible(q.scope_id)
        and public.operational_scope_visible(i.scope_id)
        and (
          sp.id is null
          or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(sp.user_id)
        )
    ) rows
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_placement_student_dataset() from public, anon;
grant execute on function public.list_placement_student_dataset() to authenticated;

create or replace function public.search_placement_journey_identity_ids(p_term text)
returns uuid[]
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_term text;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return array[]::uuid[];
  end if;
  v_inst := public.current_app_user_institution_id();
  v_term := nullif(btrim(coalesce(p_term, '')), '');
  if v_inst is null or v_term is null then
    return array[]::uuid[];
  end if;
  v_term := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select array_agg(distinct i.id)
    from public.placement_student_identities i
    left join public.student_profiles sp
      on sp.id = i.student_profile_id
     and sp.institution_id = i.institution_id
    left join public.placement_student_qualifications q
      on q.placement_identity_id = i.id
     and q.institution_id = i.institution_id
     and public.operational_scope_visible(q.scope_id)
    where i.institution_id = v_inst
      and public.operational_scope_visible(i.scope_id)
      and (
        sp.id is null
        or (sp.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(sp.user_id)
      )
      and (
        sp.full_name ilike v_term escape '\'
        or sp.register_number ilike v_term escape '\'
        or q.full_name ilike v_term escape '\'
      )
  ), array[]::uuid[]);
end;
$function$;

revoke all on function public.search_placement_journey_identity_ids(text) from public, anon;
grant execute on function public.search_placement_journey_identity_ids(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Student self-service Placement SECURITY DEFINER RPCs (6 functions)
-- ---------------------------------------------------------------------------
create or replace function public.list_own_placement_drive_cards()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_student uuid;
begin
  if auth.uid() is null or not public.is_student() or not public.current_app_user_is_active() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'drive_id', d.id,
      'company_name', c.company_name,
      'title', d.title,
      'job_role', d.job_role,
      'job_location', d.job_location,
      'work_mode', d.work_mode,
      'job_description', d.job_description,
      'drive_start_at', d.drive_start_at,
      'status', d.status,
      'registration_status', r.status
    ) order by d.drive_start_at desc nulls last)
    from public.placement_registrations r
    join public.placement_drives d
      on d.id = r.drive_id
     and d.institution_id = r.institution_id
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    where r.student_id = v_student
      and r.institution_id = v_inst
      and public.operational_scope_visible(r.scope_id)
      and public.operational_scope_visible(d.scope_id)
      and public.operational_scope_visible(c.scope_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_drive_cards() from public, anon;
grant execute on function public.list_own_placement_drive_cards() to authenticated;

create or replace function public.list_own_placement_final_selection()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_student uuid;
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.published_at desc nulls last)
    from (
      select
        r.id,
        r.drive_id,
        r.status,
        coalesce(r.selected_role, d.job_role) as role,
        coalesce(r.selected_location, d.job_location) as location,
        r.selection_date,
        fs.status as final_selection_status,
        fs.published_at,
        d.company_id,
        c.company_name as company_name,
        d.title as drive_title,
        d.job_role as drive_job_role,
        d.job_location as drive_job_location
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.placement_drives d
        on d.id = r.drive_id
       and d.institution_id = r.institution_id
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = d.institution_id
      where r.student_id = v_student
        and r.institution_id = v_inst
        and fs.status in ('PUBLISHED', 'CLOSED')
        and public.operational_scope_visible(r.scope_id)
        and public.operational_scope_visible(fs.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_final_selection() from public, anon;
grant execute on function public.list_own_placement_final_selection() to authenticated;

create or replace function public.list_own_placement_interview_schedule()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_student uuid;
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_INTERVIEW_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_INTERVIEW_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x))
    from (
      select
        a.id,
        a.drive_id,
        a.stage_id,
        a.session_id,
        a.scheduled_start_at,
        a.scheduled_end_at,
        a.status,
        s.mode,
        s.venue,
        s.meeting_url,
        s.joining_instructions,
        s.title as session_title,
        st.display_name as stage_display_name,
        st.stage_type
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_stages st
        on st.id = a.stage_id
       and st.institution_id = a.institution_id
      where a.student_id = v_student
        and a.institution_id = v_inst
        and a.status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED')
        and s.status in ('SCHEDULED', 'CANCELLED')
        and public.operational_scope_visible(a.scope_id)
        and public.operational_scope_visible(s.scope_id)
        and public.operational_scope_visible(st.scope_id)
      order by a.scheduled_start_at
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_interview_schedule() from public, anon;
grant execute on function public.list_own_placement_interview_schedule() to authenticated;

create or replace function public.list_own_placement_joinings()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst    uuid;
  v_student uuid;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_JOINING_UNAUTHENTICATED'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_JOINING_FORBIDDEN'; end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.created_at desc)
    from (
      select
        j.id,
        j.offer_id,
        j.drive_id,
        j.company_id,
        j.status,
        j.actual_joining_date,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.employee_id,
        j.joining_reference,
        j.created_at,
        j.updated_at,
        o.expected_joining_date,
        c.company_name,
        d.title as drive_title
      from public.placement_joinings j
      join public.placement_offers o
        on o.id = j.offer_id and o.institution_id = j.institution_id
      join public.placement_drives d
        on d.id = j.drive_id and d.institution_id = j.institution_id
      join public.placement_companies c
        on c.id = j.company_id and c.institution_id = j.institution_id
      where j.student_id = v_student
        and j.institution_id = v_inst
        and public.operational_scope_visible(j.scope_id)
        and public.operational_scope_visible(o.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_joinings() from public, anon;
grant execute on function public.list_own_placement_joinings() to authenticated;

create or replace function public.list_own_placement_offers()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_inst    uuid;
  v_student uuid;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.published_at desc nulls last)
    from (
      select
        o.id,
        o.final_selection_result_id,
        o.drive_id,
        o.company_id,
        case
          when o.status = 'PUBLISHED'
           and o.acceptance_deadline is not null
           and now() > o.acceptance_deadline
          then 'EXPIRED'
          else o.status
        end as status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.currency,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.decline_reason_code,
        o.decline_reason_text,
        o.student_decision_at,
        o.published_at,
        o.withdrawn_at,
        o.withdrawal_reason,
        c.company_name,
        d.title as drive_title
      from public.placement_offers o
      join public.placement_drives d
        on d.id = o.drive_id and d.institution_id = o.institution_id
      join public.placement_companies c
        on c.id = o.company_id and c.institution_id = o.institution_id
      where o.student_id = v_student
        and o.institution_id = v_inst
        and o.status in ('PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')
        and public.operational_scope_visible(o.scope_id)
        and public.operational_scope_visible(d.scope_id)
        and public.operational_scope_visible(c.scope_id)
    ) x
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_offers() from public, anon;
grant execute on function public.list_own_placement_offers() to authenticated;

create or replace function public.list_own_placement_opportunities()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_student uuid;
begin
  if auth.uid() is null
    or not public.is_student()
    or not public.current_app_user_is_active() then
    return '[]'::jsonb;
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;

  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'drive_id', d.id,
      'drive_code', d.drive_code,
      'title', d.title,
      'company_name', c.company_name,
      'job_role', d.job_role,
      'job_location', d.job_location,
      'work_mode', d.work_mode,
      'drive_start_at', d.drive_start_at,
      'registration_opens_at', d.registration_opens_at,
      'registration_deadline', d.registration_deadline,
      'status', d.status,
      'existing_response', r.status,
      'rule_version', g.rule_version,
      'is_eligible', exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = d.id
          and s.institution_id = v_inst
          and s.student_id = v_student
          and g.rule_version is not null
          and s.rule_version = g.rule_version
          and s.eligible = true
          and public.operational_scope_visible(s.scope_id)
      )
    ) order by d.registration_deadline asc nulls last)
    from public.placement_drives d
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    left join lateral (
      select generations.rule_version
      from public.placement_eligibility_generations generations
      where generations.drive_id = d.id
        and generations.institution_id = d.institution_id
        and public.operational_scope_visible(generations.scope_id)
      order by generations.rule_version desc
      limit 1
    ) g on true
    left join public.placement_registrations r
      on r.drive_id = d.id
     and r.institution_id = d.institution_id
     and r.student_id = v_student
     and public.operational_scope_visible(r.scope_id)
    where d.institution_id = v_inst
      and public.operational_scope_visible(d.scope_id)
      and public.operational_scope_visible(c.scope_id)
      and d.status = 'OPEN'
      and d.registration_opens_at is not null
      and d.registration_deadline is not null
      and now() >= d.registration_opens_at
      and now() <= d.registration_deadline
      and (
        d.application_audience = 'OPEN'
        or (
          g.rule_version is not null
          and (
            exists (
              select 1
              from public.placement_eligibility_snapshots s
              where s.drive_id = d.id
                and s.institution_id = v_inst
                and s.student_id = v_student
                and s.rule_version = g.rule_version
                and s.eligible = true
                and public.operational_scope_visible(s.scope_id)
            )
            or exists (
              select 1
              from public.placement_candidate_inclusions i
              where i.drive_id = d.id
                and i.institution_id = v_inst
                and i.student_id = v_student
                and public.operational_scope_visible(i.scope_id)
            )
          )
        )
      )
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_own_placement_opportunities() from public, anon;
grant execute on function public.list_own_placement_opportunities() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Academic / Campus / Admissions SECURITY DEFINER RPCs (4 functions)
-- ---------------------------------------------------------------------------
create or replace function public.list_academic_attendance_session_roster(p_session_id uuid)
returns table(
  enrolment_id uuid,
  student_profile_id uuid,
  enrolment_status text,
  register_number text,
  full_name text,
  profile_status text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    enrolment.id,
    enrolment.student_profile_id,
    enrolment.status,
    profile.register_number,
    profile.full_name,
    profile.status
  from public.academic_attendance_sessions session
  join public.student_academic_enrolments enrolment
    on enrolment.institution_id = session.institution_id
   and enrolment.programme_id = session.programme_id
   and enrolment.batch_id = session.batch_id
   and enrolment.semester_id = session.semester_id
   and enrolment.section_id = session.section_id
   and enrolment.effective_from <= session.attendance_date
   and (enrolment.effective_to is null or enrolment.effective_to >= session.attendance_date)
  join public.student_profiles profile
    on profile.id = enrolment.student_profile_id
   and profile.institution_id = enrolment.institution_id
  where session.id = p_session_id
    and session.institution_id = public.current_app_user_institution_id()
    and public.current_app_user_is_active()
    and public.operational_scope_visible(session.scope_id)
    and public.operational_scope_visible(enrolment.scope_id)
    and (
      profile.user_id = auth.uid()
      or (
        (profile.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(profile.user_id)
      )
    )
    and (
      (
        public.is_academic_admin()
        and public.academic_enrolment_section_campus_visible(session.section_id)
      )
      or (
        public.is_faculty_coordinator()
        and public.coordinator_has_scope(
          session.programme_id,
          session.batch_id,
          session.semester_id,
          session.section_id
        )
      )
      or public.academic_attendance_faculty_can_access(
        session.mode,
        session.programme_id,
        session.batch_id,
        session.semester_id,
        session.section_id,
        session.subject_id,
        session.attendance_date
      )
    )
    and not exists (
      select 1
      from public.student_academic_enrolments later
      where later.student_profile_id = enrolment.student_profile_id
        and later.institution_id = enrolment.institution_id
        and later.id <> enrolment.id
        and later.effective_from > enrolment.effective_from
        and later.effective_from <= session.attendance_date
        and (later.effective_to is null or later.effective_to >= session.attendance_date)
        and public.operational_scope_visible(later.scope_id)
    );
$function$;

revoke all on function public.list_academic_attendance_session_roster(uuid) from public, anon;
grant execute on function public.list_academic_attendance_session_roster(uuid) to authenticated;

create or replace function public.list_student_campus_transfer_history(p_student_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or p_student_profile_id is null then
    return '[]'::jsonb;
  end if;
  if not (
    public.is_global_super_admin()
    or public.is_academic_admin()
    or public.is_admissions_module_admin()
  ) then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or not exists (
    select 1
    from public.student_profiles profile
    where profile.id = p_student_profile_id
      and profile.institution_id = v_inst
      and (
        profile.user_id = auth.uid()
        or (
          (profile.user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(profile.user_id)
        )
      )
  ) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', transfer.id,
      'student_profile_id', transfer.student_profile_id,
      'from_campus_id', transfer.from_campus_id,
      'from_campus_code', from_campus.code,
      'from_campus_name', from_campus.name,
      'to_campus_id', transfer.to_campus_id,
      'to_campus_code', to_campus.code,
      'to_campus_name', to_campus.name,
      'effective_on', transfer.effective_on,
      'reason', transfer.reason,
      'note', transfer.note,
      'status', transfer.status,
      'initiated_by', transfer.initiated_by,
      'initiated_by_name', actor.full_name,
      'completed_at', transfer.completed_at,
      'created_at', transfer.created_at
    ) order by transfer.created_at desc)
    from public.student_campus_transfers transfer
    join public.campuses from_campus on from_campus.id = transfer.from_campus_id
    join public.campuses to_campus on to_campus.id = transfer.to_campus_id
    join public.users actor on actor.id = transfer.initiated_by
    where transfer.student_profile_id = p_student_profile_id
      and transfer.institution_id = v_inst
      and public.operational_scope_visible(transfer.scope_id)
      and (
        public.is_global_super_admin()
        or public.operational_row_campus_visible(transfer.from_campus_id)
        or (
          public.is_academic_admin()
          and public.operational_row_campus_visible(transfer.to_campus_id)
        )
      )
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.list_student_campus_transfer_history(uuid) from public, anon;
grant execute on function public.list_student_campus_transfer_history(uuid) to authenticated;

create or replace function public.list_my_faculty_interview_assignments()
returns table(
  interview_id uuid,
  scheduled_at timestamp with time zone,
  duration_minutes integer,
  status text,
  meeting_link text,
  application_number text,
  programme_name text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    i.id,
    i.scheduled_at,
    i.duration_minutes,
    i.status,
    i.meeting_link,
    a.application_number,
    p.name
  from public.admission_interview_panel_assignments assignment
  join public.admission_interviews i
    on i.id = assignment.interview_id
   and i.institution_id = assignment.institution_id
  join public.admission_applications a
    on a.id = i.application_id
   and a.institution_id = i.institution_id
  left join public.admission_program_offerings offering
    on offering.id = a.admission_program_offering_id
   and offering.institution_id = a.institution_id
  left join public.programmes p
    on p.id = offering.programme_id
   and p.institution_id = offering.institution_id
  where assignment.user_id = auth.uid()
    and assignment.status = 'ACTIVE'
    and assignment.institution_id = public.current_app_user_institution_id()
    and public.current_app_user_is_active()
    and public.is_active_institution_faculty(auth.uid())
    and public.operational_scope_visible(i.scope_id)
    and public.operational_scope_visible(a.scope_id)
  order by i.scheduled_at desc
  limit 30;
$function$;

revoke all on function public.list_my_faculty_interview_assignments() from public, anon;
grant execute on function public.list_my_faculty_interview_assignments() to authenticated;

create or replace function public.get_admission_cancellation_context(p_confirmation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_student public.student_profiles%rowtype;
  v_has_handover boolean := false;
begin
  if not (
    public.is_admissions_confirmation_manager()
    or public.is_admissions_confirmation_reader()
  ) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
    and public.operational_scope_visible(scope_id);
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
    and public.operational_scope_visible(scope_id);
  v_has_handover := found;

  if v_has_handover and v_handover.academic_enrollment_id is not null then
    select * into v_enrol
    from public.student_academic_enrolments
    where id = v_handover.academic_enrollment_id
      and institution_id = v_inst
      and public.operational_scope_visible(scope_id);
  end if;

  if v_has_handover
     and v_enrol.id is null
     and v_handover.student_profile_id is not null then
    select * into v_enrol
    from public.student_academic_enrolments
    where student_profile_id = v_handover.student_profile_id
      and institution_id = v_inst
      and status = 'ACTIVE'
      and public.operational_scope_visible(scope_id)
    limit 1;
  end if;

  if v_has_handover and v_handover.student_profile_id is not null then
    select * into v_student
    from public.student_profiles
    where id = v_handover.student_profile_id
      and institution_id = v_inst
      and (
        (user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(user_id)
      );
  end if;

  return jsonb_build_object(
    'confirmation_id', v_conf.id,
    'confirmation_status', v_conf.status,
    'handover_completed', coalesce(v_has_handover and v_handover.status = 'COMPLETED', false),
    'handover_id', v_handover.id,
    'handover_status', v_handover.status,
    'user_id', v_handover.user_id,
    'student_profile_id', v_handover.student_profile_id,
    'academic_enrollment_id', coalesce(v_enrol.id, v_handover.academic_enrollment_id),
    'academic_enrollment_status', v_enrol.status,
    'student_register_number', v_student.register_number,
    'student_full_name', v_student.full_name
  );
end;
$function$;

revoke all on function public.get_admission_cancellation_context(uuid) from public, anon;
grant execute on function public.get_admission_cancellation_context(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admissions & Data Protection deleted-leads / deletion-request RPCs
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.data_protection_deletion_request_batches') is not null and to_regprocedure('public.data_protection_institution_timezone(uuid)') is not null then
    execute $dp_fn$
create or replace function public.list_admissions_deleted_lead_date_groups(
  p_search text default null::text,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_tz text;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 60);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  v_tz := public.data_protection_institution_timezone(v_inst);

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      (timezone(v_tz, a.deleted_at))::date as archived_date,
      a.lead_id,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.status
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by
          case r.status
            when 'PENDING' then 0
            when 'APPROVED' then 1
            when 'REJECTED' then 2
            else 3
          end,
          r.requested_at desc
        limit 1
      ) as latest_status,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and public.operational_scope_visible(l.scope_id)
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or coalesce(a.deletion_reason, '') ilike v_like escape '\'
        or exists (
          select 1
          from public.data_protection_deletion_requests r
          left join public.data_protection_deletion_request_batches b on b.id = r.batch_id
          where r.target_lead_id = a.lead_id
            and (
              r.request_reference ilike v_like escape '\'
              or coalesce(b.batch_reference, '') ilike v_like escape '\'
            )
        )
      )
  ),
  grouped as (
    select
      archived_date,
      count(*)::int as archived_total,
      count(*) filter (
        where pending_id is null and eligibility = 'ELIGIBLE'
      )::int as awaiting_request,
      count(*) filter (where latest_status = 'PENDING')::int as pending_review,
      count(*) filter (where latest_status = 'APPROVED')::int as approved_count,
      count(*) filter (where latest_status = 'REJECTED')::int as rejected_count,
      count(*) filter (where latest_status = 'CANCELLED')::int as cancelled_count
    from base
    group by archived_date
  ),
  counted as (
    select count(*)::int as total from grouped
  ),
  page_rows as (
    select
      archived_date::text as "archivedDate",
      archived_total as "archivedTotal",
      awaiting_request as "awaitingRequest",
      pending_review as "pendingReview",
      approved_count as "approved",
      rejected_count as "rejected",
      cancelled_count as "cancelled",
      row_number() over (order by archived_date desc) as ord
    from grouped
  )
  select jsonb_build_object(
    'code', 'OK',
    'timezone', v_tz,
    'total', (select total from counted),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce(
      (
        select jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord)
        from page_rows
        where page_rows.ord > v_offset
          and page_rows.ord <= v_offset + v_limit
      ),
      '[]'::jsonb
    ),
    'institutionId', v_inst
  )
  into v_result;

  return v_result;
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.list_admissions_deleted_lead_date_groups(text, integer, integer) from public, anon;';
    execute 'grant execute on function public.list_admissions_deleted_lead_date_groups(text, integer, integer) to authenticated;';
  end if;
end $$;

do $$
begin
  if to_regclass('public.data_protection_deletion_request_batches') is not null and to_regprocedure('public.data_protection_institution_timezone(uuid)') is not null then
    execute $dp_fn$
create or replace function public.list_admissions_deleted_leads_for_date_group(
  p_archived_date date,
  p_search text default null::text,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_tz text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_archived_date is null then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Archived date is required.',
      'total', 0,
      'limit', v_limit,
      'offset', v_offset,
      'items', '[]'::jsonb,
      'institutionId', v_inst
    );
  end if;

  v_tz := public.data_protection_institution_timezone(v_inst);

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      a.deletion_reason,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id,
      (
        select r.status
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by
          case r.status
            when 'PENDING' then 0
            when 'APPROVED' then 1
            when 'REJECTED' then 2
            else 3
          end,
          r.requested_at desc
        limit 1
      ) as review_status,
      (
        select b.batch_reference
        from public.data_protection_deletion_requests r
        join public.data_protection_deletion_request_batches b on b.id = r.batch_id
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by r.requested_at desc
        limit 1
      ) as batch_reference
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and public.operational_scope_visible(l.scope_id)
      and (timezone(v_tz, a.deleted_at))::date = p_archived_date
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or coalesce(a.deletion_reason, '') ilike v_like escape '\'
      )
  ),
  counted as (
    select count(*)::int as total from base
  ),
  page_rows as (
    select
      lead_id as "leadId",
      lead_number as "leadNumber",
      display_name as "displayName",
      source,
      deleted_at as "deletedAt",
      deleted_by_name as "deletedByName",
      deletion_reason as "deletionReason",
      eligibility,
      pending_reference as "pendingRequestReference",
      pending_request_id as "pendingRequestId",
      (pending_requester_id = auth.uid()) as "pendingIsOwn",
      review_status as "reviewStatus",
      batch_reference as "batchReference",
      (
        eligibility = 'ELIGIBLE'
        and pending_request_id is null
      ) as "selectable",
      row_number() over (order by deleted_at desc, lead_id asc) as ord
    from base
  )
  select jsonb_build_object(
    'code', 'OK',
    'archivedDate', p_archived_date::text,
    'timezone', v_tz,
    'total', (select total from counted),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce(
      (
        select jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord)
        from page_rows
        where page_rows.ord > v_offset
          and page_rows.ord <= v_offset + v_limit
      ),
      '[]'::jsonb
    ),
    'institutionId', v_inst
  )
  into v_result;

  return v_result;
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer) from public, anon;';
    execute 'grant execute on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer) to authenticated;';
  end if;
end $$;

create or replace function public.list_admissions_deleted_leads_for_deletion_request(
  p_search text default null::text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and public.operational_scope_visible(l.scope_id)
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
      )
  )
  select count(*) into v_total from base;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and public.operational_scope_visible(l.scope_id)
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        source,
        deleted_at as "deletedAt",
        deleted_by_name as "deletedByName",
        eligibility,
        pending_reference as "pendingRequestReference",
        pending_request_id as "pendingRequestId",
        (pending_requester_id = auth.uid()) as "pendingIsOwn",
        row_number() over (order by deleted_at desc, lead_id asc) as ord
      from base
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutionId', v_inst
  );
end;
$function$;

revoke all on function public.list_admissions_deleted_leads_for_deletion_request(text, integer, integer) from public, anon;
grant execute on function public.list_admissions_deleted_leads_for_deletion_request(text, integer, integer) to authenticated;

do $$
begin
  if to_regprocedure('public.data_protection_soft_governance_status(uuid,text,uuid)') is not null then
    execute $dp_fn$
create or replace function public.get_data_protection_record_governance_indicator(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_status text;
  v_can_view boolean := false;
  v_lead_scope uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_institution_id is null or p_record_category is null or p_record_id is null then
    return jsonb_build_object('code', 'VALIDATION_ERROR', 'message', 'institution, category, and record id are required');
  end if;

  select l.scope_id into v_lead_scope
  from public.admission_leads l
  where l.id = p_record_id
    and l.institution_id = p_institution_id;

  if public.is_canonical_global_super_admin() then
    if not found or public.cross_inst_scope_visible_for_gsa(v_lead_scope) then
      v_can_view := true;
    end if;
  elsif public.is_admissions_leads_writer()
        and found
        and public.operational_scope_visible(v_lead_scope)
        and exists (
          select 1 from public.users u
          where u.id = auth.uid() and u.institution_id = p_institution_id
        ) then
    v_can_view := true;
  end if;

  if not v_can_view then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  begin
    v_status := public.data_protection_soft_governance_status(
      p_institution_id, p_record_category, p_record_id
    );
  exception when others then
    v_status := 'REVIEW_REQUIRED';
  end;

  return jsonb_build_object(
    'code', 'OK',
    'institutionId', p_institution_id,
    'recordCategory', p_record_category,
    'recordId', p_record_id,
    'softStatus', v_status,
    'label', case v_status
      when 'LEGAL_HOLD_ACTIVE' then 'LEGAL HOLD ACTIVE'
      when 'RETENTION_ACTIVE' then 'RETENTION ACTIVE'
      when 'DELETION_BLOCKED' then 'DELETION BLOCKED'
      else 'REVIEW REQUIRED'
    end,
    'physicalPurgeAuthorized', false
  );
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.get_data_protection_record_governance_indicator(uuid, text, uuid) from public, anon;';
    execute 'grant execute on function public.get_data_protection_record_governance_indicator(uuid, text, uuid) to authenticated;';
  end if;
end $$;

do $$
begin
  if to_regclass('public.data_protection_deletion_request_batches') is not null then
    execute $dp_fn$
create or replace function public.get_data_protection_deletion_request_batch(p_batch_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_batch public.data_protection_deletion_request_batches%rowtype;
  v_institution_name text;
  v_requester_name text;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_batch_id is null then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select * into v_batch
  from public.data_protection_deletion_request_batches
  where id = p_batch_id;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if not public.data_protection_can_view_deletion_request(
    v_batch.requested_by_user_id,
    v_batch.institution_id
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not public.user_id_data_class_visible(v_batch.requested_by_user_id) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  select i.name into v_institution_name
  from public.institutions i where i.id = v_batch.institution_id;

  select u.full_name into v_requester_name
  from public.users u where u.id = v_batch.requested_by_user_id;

  select coalesce(jsonb_agg(to_jsonb(row_item) order by row_item."requestedAt" asc), '[]'::jsonb)
  into v_items
  from (
    select
      r.id,
      r.request_reference as "requestReference",
      r.target_lead_id as "leadId",
      l.lead_number as "leadNumber",
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as "displayName",
      a.deletion_reason as "deletionReason",
      a.deleted_at as "deletedAt",
      r.status,
      r.request_reason as "requestReason",
      r.decision_reason as "decisionReason",
      r.requested_at as "requestedAt",
      r.reviewed_at as "reviewedAt",
      public.data_protection_deletion_request_eligibility(r.target_lead_id) as eligibility,
      (
        v_is_gsa
        and r.status = 'PENDING'
        and r.requester_user_id is distinct from auth.uid()
        and public.data_protection_deletion_request_eligibility(r.target_lead_id) = 'ELIGIBLE'
      ) as "decisionEligible"
    from public.data_protection_deletion_requests r
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    where r.batch_id = p_batch_id
      and (
        (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
        or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
      )
  ) row_item;

  return jsonb_build_object(
    'code', 'OK',
    'id', v_batch.id,
    'batchReference', v_batch.batch_reference,
    'institutionId', v_batch.institution_id,
    'institutionName', v_institution_name,
    'requestedByUserId', v_batch.requested_by_user_id,
    'requesterName', v_requester_name,
    'commonReason', v_batch.common_reason,
    'status', v_batch.status,
    'requestedAt', v_batch.requested_at,
    'itemTotal', jsonb_array_length(v_items),
    'pendingTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      join public.admission_leads l on l.id = r.target_lead_id
      where r.batch_id = p_batch_id
        and r.status = 'PENDING'
        and (
          (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
          or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
        )
    ),
    'approvedTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      join public.admission_leads l on l.id = r.target_lead_id
      where r.batch_id = p_batch_id
        and r.status = 'APPROVED'
        and (
          (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
          or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
        )
    ),
    'rejectedTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      join public.admission_leads l on l.id = r.target_lead_id
      where r.batch_id = p_batch_id
        and r.status = 'REJECTED'
        and (
          (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
          or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
        )
    ),
    'items', v_items,
    'viewerIsGlobalSuperAdmin', v_is_gsa,
    'purgeAuthorized', false
  );
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.get_data_protection_deletion_request_batch(uuid) from public, anon;';
    execute 'grant execute on function public.get_data_protection_deletion_request_batch(uuid) to authenticated;';
  end if;
end $$;

create or replace function public.list_data_protection_deleted_leads(
  p_search text default null::text,
  p_institution_id uuid default null::uuid,
  p_deleted_by uuid default null::uuid,
  p_deleted_from date default null::date,
  p_deleted_to date default null::date,
  p_status text default 'ALL'::text,
  p_sort text default 'deleted_desc'::text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_sort text := coalesce(nullif(btrim(p_sort), ''), 'deleted_desc');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_institutions jsonb;
  v_deleted_by jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in ('ALL', 'ELIGIBLE', 'ALREADY_RESTORED', 'CONFLICT') then
    v_status := 'ALL';
  end if;
  if v_sort not in ('deleted_desc', 'deleted_asc', 'reference') then
    v_sort := 'deleted_desc';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with classified as (
    select
      a.id as archive_id,
      a.lead_id,
      a.lead_number,
      a.display_name,
      a.source as archive_source,
      a.deleted_at as archive_deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      l.source as live_source,
      l.deleted_at as live_deleted_at,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where public.cross_inst_scope_visible_for_gsa(l.scope_id)
  )
  select jsonb_build_object(
    'totalDeleted', count(*) filter (where restore_code is distinct from 'ALREADY_RESTORED'),
    'eligible', count(*) filter (where restore_code = 'ELIGIBLE'),
    'recentlyDeleted', count(*) filter (
      where restore_code is distinct from 'ALREADY_RESTORED'
        and archive_deleted_at >= now() - interval '7 days'
    ),
    'restored', count(*) filter (where restore_code = 'ALREADY_RESTORED'),
    'conflicts', count(*) filter (
      where restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
    )
  )
  into v_summary
  from classified;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
  into v_institutions
  from (
    select distinct i.id, i.name
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where public.cross_inst_scope_visible_for_gsa(l.scope_id)
  ) institutions;

  select coalesce(
    jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name),
    '[]'::jsonb
  )
  into v_deleted_by
  from (
    select distinct a.deleted_by as id, coalesce(a.deleted_by_name, 'Unknown') as name
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.deleted_by is not null
      and public.cross_inst_scope_visible_for_gsa(l.scope_id)
      and public.user_id_data_class_visible(a.deleted_by)
  ) actors;

  with classified as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where public.cross_inst_scope_visible_for_gsa(l.scope_id)
      and (p_institution_id is null or a.institution_id = p_institution_id)
      and (p_deleted_by is null or a.deleted_by = p_deleted_by)
      and (p_deleted_from is null or a.deleted_at >= p_deleted_from::timestamptz)
      and (p_deleted_to is null or a.deleted_at < (p_deleted_to::timestamptz + interval '1 day'))
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  ),
  filtered as (
    select *
    from classified
    where (v_status = 'ALL' and restore_code is distinct from 'ALREADY_RESTORED')
      or (v_status = 'ELIGIBLE' and restore_code = 'ELIGIBLE')
      or (v_status = 'ALREADY_RESTORED' and restore_code = 'ALREADY_RESTORED')
      or (
        v_status = 'CONFLICT'
        and restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
      )
  )
  select count(*) into v_total from filtered;

  with classified as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where public.cross_inst_scope_visible_for_gsa(l.scope_id)
      and (p_institution_id is null or a.institution_id = p_institution_id)
      and (p_deleted_by is null or a.deleted_by = p_deleted_by)
      and (p_deleted_from is null or a.deleted_at >= p_deleted_from::timestamptz)
      and (p_deleted_to is null or a.deleted_at < (p_deleted_to::timestamptz + interval '1 day'))
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  ),
  filtered as (
    select *
    from classified
    where (v_status = 'ALL' and restore_code is distinct from 'ALREADY_RESTORED')
      or (v_status = 'ELIGIBLE' and restore_code = 'ELIGIBLE')
      or (v_status = 'ALREADY_RESTORED' and restore_code = 'ALREADY_RESTORED')
      or (
        v_status = 'CONFLICT'
        and restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        source,
        deleted_at as "deletedAt",
        deleted_by as "deletedBy",
        deleted_by_name as "deletedByName",
        institution_id as "institutionId",
        institution_name as "institutionName",
        restore_code as "code",
        false as "campusSupported",
        row_number() over (
          order by
            case when v_sort = 'deleted_asc' then deleted_at end asc,
            case when v_sort = 'deleted_desc' then deleted_at end desc,
            case when v_sort = 'reference' then lead_number end asc,
            lead_id asc
        ) as ord
      from filtered
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'summary', v_summary,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutions', v_institutions,
    'deletedBy', v_deleted_by,
    'campusSupported', false
  );
end;
$function$;

revoke all on function public.list_data_protection_deleted_leads(text, uuid, uuid, date, date, text, text, integer, integer) from public, anon;
grant execute on function public.list_data_protection_deleted_leads(text, uuid, uuid, date, date, text, text, integer, integer) to authenticated;

do $$
begin
  if to_regclass('public.data_protection_deletion_request_batches') is not null then
    execute $dp_fn$
create or replace function public.list_data_protection_deletion_request_batches(
  p_search text default null::text,
  p_institution_id uuid default null::uuid,
  p_status text default 'ALL'::text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_is_writer boolean := public.is_admissions_leads_writer();
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or (not v_is_gsa and not v_is_writer) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not v_is_gsa and v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in (
    'ALL', 'PENDING', 'PARTIALLY_REVIEWED', 'APPROVED', 'REJECTED', 'COMPLETED_MIXED', 'CANCELLED'
  ) then
    v_status := 'ALL';
  end if;

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with scoped as (
    select
      b.*,
      i.name as institution_name,
      u.full_name as requester_name,
      (
        select count(*)::int
        from public.data_protection_deletion_requests r
        join public.admission_leads l on l.id = r.target_lead_id
        where r.batch_id = b.id
          and (
            (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
            or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
          )
      ) as item_total,
      (
        select count(*)::int
        from public.data_protection_deletion_requests r
        join public.admission_leads l on l.id = r.target_lead_id
        where r.batch_id = b.id
          and r.status = 'PENDING'
          and (
            (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
            or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
          )
      ) as pending_total
    from public.data_protection_deletion_request_batches b
    join public.institutions i on i.id = b.institution_id
    join public.users u on u.id = b.requested_by_user_id
    where (
      v_is_gsa
      or (
        b.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(b.requested_by_user_id, b.institution_id)
      )
    )
      and public.identity_data_class_visible(u.data_class)
      and (not v_is_gsa or p_institution_id is null or b.institution_id = p_institution_id)
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (v_status = 'ALL' or b.status = v_status)
      and (
        v_like is null
        or b.batch_reference ilike v_like escape '\'
        or u.full_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
        or b.common_reason ilike v_like escape '\'
      )
  )
  select count(*) into v_total from scoped where item_total > 0;

  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        id,
        batch_reference as "batchReference",
        institution_id as "institutionId",
        institution_name as "institutionName",
        requested_by_user_id as "requestedByUserId",
        requester_name as "requesterName",
        common_reason as "commonReason",
        status,
        requested_at as "requestedAt",
        item_total as "itemTotal",
        pending_total as "pendingTotal",
        row_number() over (order by requested_at desc, id asc) as ord
      from (
        select
          b.*,
          i.name as institution_name,
          u.full_name as requester_name,
          (
            select count(*)::int
            from public.data_protection_deletion_requests r
            join public.admission_leads l on l.id = r.target_lead_id
            where r.batch_id = b.id
              and (
                (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
                or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
              )
          ) as item_total,
          (
            select count(*)::int
            from public.data_protection_deletion_requests r
            join public.admission_leads l on l.id = r.target_lead_id
            where r.batch_id = b.id
              and r.status = 'PENDING'
              and (
                (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
                or (not v_is_gsa and public.operational_scope_visible(l.scope_id))
              )
          ) as pending_total
        from public.data_protection_deletion_request_batches b
        join public.institutions i on i.id = b.institution_id
        join public.users u on u.id = b.requested_by_user_id
        where (
          v_is_gsa
          or (
            b.institution_id = v_inst
            and public.data_protection_can_view_deletion_request(b.requested_by_user_id, b.institution_id)
          )
        )
          and public.identity_data_class_visible(u.data_class)
          and (not v_is_gsa or p_institution_id is null or b.institution_id = p_institution_id)
          and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
          and (v_status = 'ALL' or b.status = v_status)
          and (
            v_like is null
            or b.batch_reference ilike v_like escape '\'
            or u.full_name ilike v_like escape '\'
            or i.name ilike v_like escape '\'
            or b.common_reason ilike v_like escape '\'
          )
      ) scoped_inner
      where scoped_inner.item_total > 0
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'viewerIsGlobalSuperAdmin', v_is_gsa
  );
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.list_data_protection_deletion_request_batches(text, uuid, text, integer, integer) from public, anon;';
    execute 'grant execute on function public.list_data_protection_deletion_request_batches(text, uuid, text, integer, integer) to authenticated;';
  end if;
end $$;

create or replace function public.list_data_protection_deletion_requests(
  p_search text default null::text,
  p_institution_id uuid default null::uuid,
  p_requester_id uuid default null::uuid,
  p_requested_from date default null::date,
  p_requested_to date default null::date,
  p_status text default 'ALL'::text,
  p_record_type text default 'ALL'::text,
  p_sort text default 'requested_desc'::text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_is_writer boolean := public.is_admissions_leads_writer();
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_record_type text := coalesce(nullif(btrim(p_record_type), ''), 'ALL');
  v_sort text := coalesce(nullif(btrim(p_sort), ''), 'requested_desc');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_institutions jsonb := '[]'::jsonb;
  v_requesters jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or (not v_is_gsa and not v_is_writer) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not v_is_gsa and v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in ('ALL', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') then
    v_status := 'ALL';
  end if;
  if v_record_type not in ('ALL', 'ADMISSIONS_LEAD') then
    v_record_type := 'ALL';
  end if;
  if v_sort not in ('requested_desc', 'requested_asc', 'reference') then
    v_sort := 'requested_desc';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name,
      rv.full_name as reviewer_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    left join public.users rv on rv.id = r.reviewer_user_id
    where (
      (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
      or (
        not v_is_gsa
        and r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
        and public.operational_scope_visible(l.scope_id)
      )
    )
      and public.identity_data_class_visible(ru.data_class)
  )
  select jsonb_build_object(
    'pending', count(*) filter (where status = 'PENDING'),
    'approved', count(*) filter (where status = 'APPROVED'),
    'rejected', count(*) filter (where status = 'REJECTED'),
    'cancelled', count(*) filter (where status = 'CANCELLED'),
    'total', count(*)
  )
  into v_summary
  from scoped;

  if v_is_gsa then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_institutions
    from (
      select distinct i.id, i.name
      from public.data_protection_deletion_requests r
      join public.institutions i on i.id = r.institution_id
      join public.admission_leads l on l.id = r.target_lead_id
      where public.cross_inst_scope_visible_for_gsa(l.scope_id)
    ) institutions;

    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_requesters
    from (
      select distinct r.requester_user_id as id, u.full_name as name
      from public.data_protection_deletion_requests r
      join public.users u on u.id = r.requester_user_id
      join public.admission_leads l on l.id = r.target_lead_id
      where public.cross_inst_scope_visible_for_gsa(l.scope_id)
        and public.identity_data_class_visible(u.data_class)
    ) requesters;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_requesters
    from (
      select distinct r.requester_user_id as id, u.full_name as name
      from public.data_protection_deletion_requests r
      join public.users u on u.id = r.requester_user_id
      join public.admission_leads l on l.id = r.target_lead_id
      where r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
        and public.operational_scope_visible(l.scope_id)
        and public.identity_data_class_visible(u.data_class)
    ) requesters;
  end if;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    where (
      (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
      or (
        not v_is_gsa
        and r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
        and public.operational_scope_visible(l.scope_id)
      )
    )
      and public.identity_data_class_visible(ru.data_class)
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (not v_is_gsa or p_institution_id is null or r.institution_id = p_institution_id)
      and (p_requester_id is null or r.requester_user_id = p_requester_id)
      and (p_requested_from is null or r.requested_at >= p_requested_from::timestamptz)
      and (p_requested_to is null or r.requested_at < (p_requested_to::timestamptz + interval '1 day'))
      and (v_status = 'ALL' or r.status = v_status)
      and (v_record_type = 'ALL' or r.record_type = v_record_type)
      and (
        v_like is null
        or r.request_reference ilike v_like escape '\'
        or l.lead_number ilike v_like escape '\'
        or coalesce(a.display_name, '') ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  )
  select count(*) into v_total from scoped;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    where (
      (v_is_gsa and public.cross_inst_scope_visible_for_gsa(l.scope_id))
      or (
        not v_is_gsa
        and r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
        and public.operational_scope_visible(l.scope_id)
      )
    )
      and public.identity_data_class_visible(ru.data_class)
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (not v_is_gsa or p_institution_id is null or r.institution_id = p_institution_id)
      and (p_requester_id is null or r.requester_user_id = p_requester_id)
      and (p_requested_from is null or r.requested_at >= p_requested_from::timestamptz)
      and (p_requested_to is null or r.requested_at < (p_requested_to::timestamptz + interval '1 day'))
      and (v_status = 'ALL' or r.status = v_status)
      and (v_record_type = 'ALL' or r.record_type = v_record_type)
      and (
        v_like is null
        or r.request_reference ilike v_like escape '\'
        or l.lead_number ilike v_like escape '\'
        or coalesce(a.display_name, '') ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        id,
        request_reference as "requestReference",
        record_type as "recordType",
        institution_id as "institutionId",
        institution_name as "institutionName",
        target_lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        requester_user_id as "requesterUserId",
        requester_name as "requesterName",
        left(request_reason, 120) as "reasonSummary",
        status,
        requested_at as "requestedAt",
        reviewed_at as "reviewedAt",
        (requester_user_id = auth.uid()) as "isOwn",
        row_number() over (
          order by
            case when v_sort = 'requested_asc' then requested_at end asc,
            case when v_sort = 'requested_desc' then requested_at end desc,
            case when v_sort = 'reference' then request_reference end asc,
            id asc
        ) as ord
      from scoped
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'summary', v_summary,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutions', v_institutions,
    'requesters', v_requesters,
    'viewerIsGlobalSuperAdmin', v_is_gsa
  );
end;
$function$;

revoke all on function public.list_data_protection_deletion_requests(text, uuid, uuid, date, date, text, text, text, integer, integer) from public, anon;
grant execute on function public.list_data_protection_deletion_requests(text, uuid, uuid, date, date, text, text, text, integer, integer) to authenticated;

do $$
begin
  if to_regprocedure('public.data_protection_soft_governance_status(uuid,text,uuid)') is not null then
    execute $dp_fn$
create or replace function public.list_data_protection_lead_governance_indicators(p_lead_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_items
  from (
    select
      l.id as "leadId",
      l.institution_id as "institutionId",
      public.data_protection_soft_governance_status(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      ) as "softStatus",
      case public.data_protection_soft_governance_status(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      )
        when 'LEGAL_HOLD_ACTIVE' then 'LEGAL HOLD ACTIVE'
        when 'RETENTION_ACTIVE' then 'RETENTION ACTIVE'
        when 'DELETION_BLOCKED' then 'DELETION BLOCKED'
        else 'REVIEW REQUIRED'
      end as "label"
    from public.admission_leads l
    where l.id = any (coalesce(p_lead_ids, '{}'::uuid[]))
      and public.cross_inst_scope_visible_for_gsa(l.scope_id)
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'items', v_items,
    'physicalPurgeAuthorized', false
  );
end;
$function$;
    $dp_fn$;
    execute 'revoke all on function public.list_data_protection_lead_governance_indicators(uuid[]) from public, anon;';
    execute 'grant execute on function public.list_data_protection_lead_governance_indicators(uuid[]) to authenticated;';
  end if;
end $$;
