-- =============================================================================
-- ISSM-OS - ACADEMICS FINAL PERMANENT QA ROLLBACK
-- Developer: NIKHILESH
-- QA project: wfjfqrhrvfxhtehipnwv
-- Production: ulfpefapjpglqrqbmgxp - STRICTLY PROHIBITED
-- Prepared: 2026-12-12
--
-- Reverse dependency order of ISSM_ACADEMICS_PERMANENT_QA_INSTALL.sql:
--   1) Document Compliance (drop compliance objects; restore storage helper)
--   2) Five memberships + two faculty assignments (guarded)
--   3) Student own-enrolment RLS (restore legacy FOR ALL)
--   4) Eight security functions (restore prior canonical definitions)
--
-- Preserves: migration ledger, Admissions migrations, unrelated RLS,
-- academic_documents repository, audit history (appends rollback audits).
-- =============================================================================

begin;

do $$
declare
  v_memberships bigint;
  v_assignments_total bigint;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_subs bigint := 0;
begin
  select count(*) into v_memberships from public.data_scope_memberships;
  select count(*) into v_assignments_total from public.faculty_assignments;

  select count(*) into v_target_memberships
  from public.data_scope_memberships
  where scope_id = 'd07dacda-7652-44d6-bcb8-7f02320db5dc'
    and user_id in (
      '05075f02-b8f7-4775-81fb-e0adf9ae2177',
      '67a379d7-47c5-46ad-9e48-a64ae7ed2038',
      'd9869427-a3be-4bd9-8d75-e02e11ce2c3a',
      '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2',
      '890d911f-712f-466b-a53e-96bfc64ef1c1'
    );

  select count(*) into v_dual_assigns
  from public.faculty_assignments
  where id in (
    '20261211-0001-4000-8000-000000000001',
    '20261211-0002-4000-8000-000000000002'
  );

  if to_regclass('public.academic_document_submissions') is not null then
    execute 'select count(*) from public.academic_document_submissions' into v_subs;
  end if;

  raise notice 'PRE_ROLLBACK memberships=% assignments=% targets_m=% dual_a=% submissions=%',
    v_memberships, v_assignments_total, v_target_memberships, v_dual_assigns, v_subs;

  if v_memberships <> 3213 then
    raise exception 'PRE_ROLLBACK_FAIL: expected installed memberships=3213, got %', v_memberships;
  end if;
  if v_assignments_total <> 35 then
    raise exception 'PRE_ROLLBACK_FAIL: expected installed faculty_assignments=35, got %', v_assignments_total;
  end if;
  if v_target_memberships <> 5 then
    raise exception 'PRE_ROLLBACK_FAIL: expected 5 target memberships, got %', v_target_memberships;
  end if;
  if v_dual_assigns <> 2 then
    raise exception 'PRE_ROLLBACK_FAIL: expected 2 dual faculty assignments, got %', v_dual_assigns;
  end if;
  if v_subs <> 0 then
    raise exception 'PRE_ROLLBACK_FAIL: % document submissions exist - aborting guarded rollback', v_subs;
  end if;
  if to_regclass('public.academic_document_requirements') is null then
    raise exception 'PRE_ROLLBACK_FAIL: Document Compliance tables not present (nothing to roll back?)';
  end if;
  if to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is null then
    raise exception 'PRE_ROLLBACK_FAIL: student_can_select_own_enrolment missing';
  end if;

  raise notice 'PRE_ROLLBACK_OK (developer=NIKHILESH)';
end $$;

-- =============================================================================
-- PART R1 - DOCUMENT COMPLIANCE ROLLBACK
-- Order: drop tables/RPCs first; restore isolation-era storage_can_access;
-- then drop compliance-only storage path helpers (avoids dependency breakage).
-- =============================================================================
do $$
begin
  drop table if exists public.academic_document_review_events cascade;
  drop table if exists public.academic_document_submissions cascade;
  drop table if exists public.academic_document_requirements cascade;

  drop function if exists public.transition_academic_document_submission(uuid, text, text, integer);
  drop function if exists public.register_academic_document_submission(uuid, uuid, text, text, text, integer);
  drop function if exists public.deactivate_academic_document_requirement(uuid);
  drop function if exists public.upsert_academic_document_requirement(uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer);
  drop function if exists public.academic_document_requirement_matches_student(uuid, uuid);
  drop function if exists public.academic_compliance_can_review_student(uuid);
  drop function if exists public.academic_compliance_coordinator_can_review_student(uuid);
  drop function if exists public.academic_compliance_write_audit(text, text, uuid, jsonb, jsonb, text);
  drop function if exists public.academic_compliance_actor_role();

  raise notice 'DOCUMENT_COMPLIANCE_TABLES_AND_RPCS_DROPPED (developer=NIKHILESH)';
end $$;

-- Restore isolation-era academic_documents_storage_can_access (20261119110000)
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

-- Drop compliance-only storage path helpers only after storage_can_access restore.
drop function if exists public.academic_documents_storage_path_kind(text);
drop function if exists public.academic_documents_storage_submission_requirement_id(text);
drop function if exists public.academic_documents_storage_submission_student_id(text);

-- =============================================================================
-- PART R2 - BENCHMARK MEMBERSHIPS + FACULTY ASSIGNMENTS ROLLBACK
-- Source: QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_ROLLBACK.sql
-- =============================================================================
-- =============================================================================
-- ISSM-OS — QA BENCHMARK MEMBERSHIPS & DUAL-FACULTY (GUARDED ROLLBACK SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE GUARDED ROLLBACK SQL.
-- Guards:
--   - Deletes ONLY the 2 deterministic Dual-Faculty assignments matching their
--     exact original inserted column values (faculty_profile_id, hierarchy,
--     subject_id, scope_id, created_by IS NULL).
--   - Deletes ONLY the 5 exact TEST user memberships in scope d07dacda-....
--   - Preserves ALL audit_logs history and appends a rollback audit entry.
--   - Aborts if dependent timetable/attendance/assessment records exist on
--     the 2 assignments (prevents orphaned operational history).
-- =============================================================================

do $$
declare
  v_inst uuid := '6131c818-b55b-4ca1-9c48-0d885c32bc8d';
  v_scope uuid := 'd07dacda-7652-44d6-bcb8-7f02320db5dc';
  v_dual_fac_profile uuid := 'ddcfc5a0-7f50-4296-9d69-e25436f82d8a';
  v_alu_assign_id uuid := '20261211-0001-4000-8000-000000000001';
  v_must_assign_id uuid := '20261211-0002-4000-8000-000000000002';
  v_deleted_assignments integer;
  v_deleted_memberships integer;
begin
  -- 1. Guard: abort if timetable entries reference either deterministic assignment
  if exists (
    select 1 from public.timetable_entries
    where faculty_assignment_id in (v_alu_assign_id, v_must_assign_id)
  ) then
    raise exception 'ROLLBACK_ABORT: dependent timetable_entries exist for deterministic dual-faculty assignments';
  end if;

  -- 2. Delete ONLY the 2 exact deterministic assignments matching original values
  delete from public.faculty_assignments
  where (
    id = v_alu_assign_id
    and institution_id = v_inst
    and faculty_profile_id = v_dual_fac_profile
    and programme_id = '52620ec7-6fbe-4470-9e02-cff8b3f7755a'
    and batch_id = '67f16721-0874-46f2-b6b7-4ac35c07e92b'
    and semester_id = '27efb250-f87e-4aa1-b69a-a26159f90d47'
    and section_id = 'd68030f0-21ad-4cb5-a60e-a0c39b246883'
    and subject_id = 'fb9e581a-a135-4940-af75-0e4b7ce637b1'
    and scope_id = v_scope
    and created_by is null
  )
  or (
    id = v_must_assign_id
    and institution_id = v_inst
    and faculty_profile_id = v_dual_fac_profile
    and programme_id = 'fe689209-ac38-4e5c-9382-c22b32979b27'
    and batch_id = 'c8bbcf7f-c49a-4f72-9084-0f39294ded91'
    and semester_id = '87d487d7-1b61-4ea3-85d1-a790c051e9c3'
    and section_id = '65ecda6e-2a53-436b-8920-c8b9bc9b10e2'
    and subject_id = 'd8f18802-43ac-44eb-abf6-274dcdf3049b'
    and scope_id = v_scope
    and created_by is null
  );
  get diagnostics v_deleted_assignments = row_count;

  -- 3. Delete ONLY the 5 exact target memberships in scope d07dacda-...
  delete from public.data_scope_memberships
  where scope_id = v_scope
    and user_id in (
      '05075f02-b8f7-4775-81fb-e0adf9ae2177',
      '67a379d7-47c5-46ad-9e48-a64ae7ed2038',
      'd9869427-a3be-4bd9-8d75-e02e11ce2c3a',
      '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2',
      '890d911f-712f-466b-a53e-96bfc64ef1c1'
    );
  get diagnostics v_deleted_memberships = row_count;

  -- 4. Preserve audit history and append rollback record
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  )
  values (
    v_inst,
    null,
    'SYSTEM',
    'QA_BENCHMARK_TEST_SCOPE_AND_FACULTY_ROLLED_BACK',
    'DATA_SCOPE',
    v_scope,
    jsonb_build_object(
      'deleted_assignments', v_deleted_assignments,
      'deleted_memberships', v_deleted_memberships
    ),
    null,
    'Guarded rollback of QA benchmark TEST memberships and Dual-Faculty assignments by developer NIKHILESH',
    jsonb_build_object('developer', 'NIKHILESH', 'environment', 'QA_ONLY', 'project_ref', 'wfjfqrhrvfxhtehipnwv')
  );
end $$;

-- =============================================================================
-- PART R3 - STUDENT OWN-ENROLMENT RLS ROLLBACK
-- Source: STUDENT_OWN_ENROLMENT_SCOPE_GUARD_ROLLBACK.sql
-- =============================================================================
-- =============================================================================
-- ISSM-OS — STUDENT OWN-ENROLMENT SCOPE GUARD (SELECT) CORRECTION
-- EXACT ROLLBACK SQL — NON-RECURSIVE VARIANT
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-12
--
-- Restores legacy restrictive FOR ALL guard and drops the correction helper.
-- =============================================================================

do $$
begin
  if to_regclass('public.student_academic_enrolments') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_ROLLBACK_ABORT: student_academic_enrolments missing';
  end if;
  if to_regprocedure('public.operational_scope_visible(uuid)') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_ROLLBACK_ABORT: operational_scope_visible missing';
  end if;
end $$;

drop policy if exists student_academic_enrolments_scope_guard_select
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_insert
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_update
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_delete
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard
  on public.student_academic_enrolments;

drop function if exists public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid);

create policy student_academic_enrolments_scope_guard
on public.student_academic_enrolments
as restrictive
for all
to authenticated
using (public.operational_scope_visible(scope_id))
with check (public.operational_scope_visible(scope_id));

do $$
declare
  v_legacy_ok boolean;
  v_split_gone boolean;
  v_fn_gone boolean;
begin
  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
      and cmd = 'ALL'
      and permissive = 'RESTRICTIVE'
  ) into v_legacy_ok;

  select not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname in (
        'student_academic_enrolments_scope_guard_select',
        'student_academic_enrolments_scope_guard_insert',
        'student_academic_enrolments_scope_guard_update',
        'student_academic_enrolments_scope_guard_delete'
      )
  ) into v_split_gone;

  v_fn_gone := to_regprocedure(
    'public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)'
  ) is null;

  if not (v_legacy_ok and v_split_gone and v_fn_gone) then
    raise exception 'STUDENT_OWN_ENROLMENT_ROLLBACK_ASSERT_FAIL: legacy FOR ALL not restored cleanly';
  end if;

  raise notice 'STUDENT_OWN_ENROLMENT_SCOPE_GUARD_ROLLBACK_OK (developer=NIKHILESH)';
end $$;

-- =============================================================================
-- PART R4 - EIGHT SECURITY FUNCTIONS ROLLBACK
-- Source: ACADEMICS_P0_SECURITY_FUNCTIONS_ROLLBACK.sql
-- =============================================================================
-- =============================================================================
-- ISSM-OS — ACADEMICS P0 SECURITY FUNCTIONS (EXECUTABLE ROLLBACK SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE ROLLBACK — RESTORES EXACT PREVIOUS CANONICAL DEFINITIONS
-- AND EXACT PREVIOUS EXECUTE ACLs FOR ALL 8 FUNCTIONS.
--
-- Note: Direct pg_proc dump via local .env.storage-qa.local failed with stale
-- credentials (401/28P01); definitions below are verbatim from the latest
-- canonical repository migrations. Before running FORWARD, ChatGPT should
-- verify the live pre-change snapshot notices match these 8 prior definitions.
-- =============================================================================

-- 1. Restore notification_assignment_recipients(uuid)
create or replace function public.notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (
  user_id uuid,
  to_email text,
  kind text
)
language sql
stable
security definer
set search_path = public
as $$
  with assignment as (
    select a.*
    from public.faculty_assignments a
    where a.id = p_faculty_assignment_id
      and a.institution_id = public.current_app_user_institution_id()
  )
  select u.id, u.email, 'FACULTY'::text
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
    and fp.status = 'ACTIVE'
  union
  select distinct u.id, u.email, 'STUDENT'::text
  from assignment a
  join public.student_academic_enrolments e
    on e.status = 'ACTIVE'
   and e.programme_id = a.programme_id
   and e.batch_id = a.batch_id
   and e.semester_id = a.semester_id
   and e.section_id = a.section_id
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  where u.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
$$;

revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated;

-- 2. Restore notification_caller_can_manage_assignments(uuid[])
create or replace function public.notification_caller_can_manage_assignments(p_assignment_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and p_assignment_ids is not null
    and cardinality(p_assignment_ids) > 0
    and (
      public.is_super_admin()
      or public.is_faculty_coordinator()
    )
    and not exists (
      select 1
      from unnest(p_assignment_ids) as aid(id)
      left join public.faculty_assignments a on a.id = aid.id
      where a.id is null
         or a.institution_id is distinct from public.current_app_user_institution_id()
         or (
           not public.is_super_admin()
           and not public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
         )
    )
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- 3. Restore academic_attendance_can_mark_draft_session(uuid)
create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and s.institution_id = public.current_app_user_institution_id()
      and s.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.academic_attendance_faculty_can_access(
          s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
        )
      )
  );
$$;

revoke all on function public.academic_attendance_can_mark_draft_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_mark_draft_session(uuid) to authenticated;

-- 4. Restore academic_attendance_can_staff_access_session(uuid)
create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.academic_attendance_faculty_can_access(
          s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
        )
      )
  );
$$;

revoke all on function public.academic_attendance_can_staff_access_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_staff_access_session(uuid) to authenticated;

-- 5. Restore faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
create or replace function public.faculty_has_subject_assignment_for_date(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_on_date is not null
    and p_subject_id is not null
    and public.current_app_user_is_active()
    and exists (
      select 1
      from public.faculty_assignments a
      join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.status = 'ACTIVE'
        and fp.status = 'ACTIVE'
        and a.institution_id = public.current_app_user_institution_id()
        and a.programme_id = p_programme_id
        and a.batch_id = p_batch_id
        and a.semester_id = p_semester_id
        and a.section_id = p_section_id
        and a.subject_id = p_subject_id
        and a.effective_from <= p_on_date
        and (a.effective_to is null or a.effective_to >= p_on_date)
    );
$$;

revoke all on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon;
grant execute on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  to authenticated;

-- 6. Restore academic_assessment_require_mutate_auth(...)
create or replace function public.academic_assessment_require_mutate_auth(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date,
  p_allow_faculty boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_app_user_institution_id() is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  if public.is_academic_admin() then
    return;
  end if;

  if public.is_faculty_coordinator()
     and public.coordinator_has_scope(p_programme_id, p_batch_id, p_semester_id, p_section_id) then
    return;
  end if;

  if p_allow_faculty
     and public.faculty_has_subject_assignment_for_date(
       p_programme_id,
       p_batch_id,
       p_semester_id,
       p_section_id,
       p_subject_id,
       p_on_date
     ) then
    return;
  end if;

  raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_assessment_require_mutate_auth(uuid, uuid, uuid, uuid, uuid, date, boolean)
  from public, anon, authenticated;

-- 7. Restore academic_marks_lock_completed_assessment(uuid)
create or replace function public.academic_marks_lock_completed_assessment(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_assessments;
begin
  if v_inst is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  select *
    into v_row
  from public.academic_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_row.status <> 'COMPLETED' then
    raise exception 'MARKS_ASSESSMENT_NOT_COMPLETED' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

revoke all on function public.academic_marks_lock_completed_assessment(uuid)
  from public, anon, authenticated;

-- 8. Restore academic_documents_coordinator_can_access_owner(text, uuid)
create or replace function public.academic_documents_coordinator_can_access_owner(
  p_owner_type text,
  p_owner_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and (
      (
        p_owner_type = 'STUDENT'
        and exists (
          select 1
          from public.student_academic_enrolments e
          where e.student_profile_id = p_owner_profile_id
            and e.institution_id = public.current_app_user_institution_id()
            and e.status = 'ACTIVE'
            and public.coordinator_has_scope(
              e.programme_id,
              e.batch_id,
              e.semester_id,
              e.section_id
            )
        )
      )
      or (
        p_owner_type = 'FACULTY'
        and exists (
          select 1
          from public.faculty_assignments a
          where a.faculty_profile_id = p_owner_profile_id
            and a.institution_id = public.current_app_user_institution_id()
            and a.status = 'ACTIVE'
            and public.coordinator_has_scope(
              a.programme_id,
              a.batch_id,
              a.semester_id,
              a.section_id
            )
        )
      )
    );
$$;

revoke all on function public.academic_documents_coordinator_can_access_owner(text, uuid)
  from public, anon, authenticated;

-- =============================================================================
-- POST-ROLLBACK ASSERTIONS
-- =============================================================================
do $$
declare
  v_memberships bigint;
  v_assignments_total bigint;
  v_assignments_active bigint;
  v_enrolments bigint;
  v_assessments bigint;
  v_attendance_sessions bigint;
  v_fn_checksum_by_name text;
  v_mig_checksum text;
  v_admissions_present integer;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_legacy_guard boolean;
begin
  select count(*) into v_memberships from public.data_scope_memberships;
  select count(*) into v_assignments_total from public.faculty_assignments;
  select count(*) into v_assignments_active from public.faculty_assignments where status = 'ACTIVE';
  select count(*) into v_enrolments from public.student_academic_enrolments where status = 'ACTIVE';
  select count(*) into v_assessments from public.academic_assessments;
  select count(*) into v_attendance_sessions from public.academic_attendance_sessions;

  select md5(string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname))
    into v_fn_checksum_by_name
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'notification_caller_can_manage_assignments',
      'notification_assignment_recipients',
      'academic_attendance_can_staff_access_session',
      'academic_attendance_can_mark_draft_session',
      'faculty_has_subject_assignment_for_date',
      'academic_assessment_require_mutate_auth',
      'academic_marks_lock_completed_assessment',
      'academic_documents_coordinator_can_access_owner'
    );

  select md5(string_agg(version || ':' || coalesce(name, ''), ',' order by version))
    into v_mig_checksum
  from supabase_migrations.schema_migrations;

  select count(*) into v_admissions_present
  from supabase_migrations.schema_migrations
  where version in ('20261211115628','20261211134359','20261211140257');

  select count(*) into v_target_memberships
  from public.data_scope_memberships
  where scope_id = 'd07dacda-7652-44d6-bcb8-7f02320db5dc'
    and user_id in (
      '05075f02-b8f7-4775-81fb-e0adf9ae2177',
      '67a379d7-47c5-46ad-9e48-a64ae7ed2038',
      'd9869427-a3be-4bd9-8d75-e02e11ce2c3a',
      '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2',
      '890d911f-712f-466b-a53e-96bfc64ef1c1'
    );

  select count(*) into v_dual_assigns
  from public.faculty_assignments
  where id in (
    '20261211-0001-4000-8000-000000000001',
    '20261211-0002-4000-8000-000000000002'
  );

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
      and cmd = 'ALL'
      and permissive = 'RESTRICTIVE'
  ) into v_legacy_guard;

  if v_memberships <> 3208 then
    raise exception 'POST_ROLLBACK_FAIL: expected 3208 memberships, got %', v_memberships;
  end if;
  if v_assignments_total <> 33 then
    raise exception 'POST_ROLLBACK_FAIL: expected 33 faculty_assignments, got %', v_assignments_total;
  end if;
  if v_assignments_active <> 31 then
    raise exception 'POST_ROLLBACK_FAIL: expected 31 ACTIVE faculty_assignments, got %', v_assignments_active;
  end if;
  if v_enrolments <> 3007 then
    raise exception 'POST_ROLLBACK_FAIL: expected 3007 ACTIVE enrolments, got %', v_enrolments;
  end if;
  if v_assessments <> 1 then
    raise exception 'POST_ROLLBACK_FAIL: expected 1 assessment, got %', v_assessments;
  end if;
  if v_attendance_sessions <> 5 then
    raise exception 'POST_ROLLBACK_FAIL: expected 5 attendance sessions, got %', v_attendance_sessions;
  end if;
  if v_target_memberships <> 0 then
    raise exception 'POST_ROLLBACK_FAIL: target memberships remaining (%)', v_target_memberships;
  end if;
  if v_dual_assigns <> 0 then
    raise exception 'POST_ROLLBACK_FAIL: dual faculty assignments remaining (%)', v_dual_assigns;
  end if;
  if not v_legacy_guard then
    raise exception 'POST_ROLLBACK_FAIL: legacy FOR ALL student scope_guard not restored';
  end if;
  if to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is not null then
    raise exception 'POST_ROLLBACK_FAIL: student_can_select_own_enrolment still present';
  end if;
  if to_regclass('public.academic_document_requirements') is not null
     or to_regclass('public.academic_document_submissions') is not null then
    raise exception 'POST_ROLLBACK_FAIL: Document Compliance tables still present';
  end if;
  if v_fn_checksum_by_name is distinct from '01e690051d46f55038fb8cc69cddfd2f'
     and v_fn_checksum_by_name is distinct from 'ecd26638523185a179f68cc5e4b01497' then
    raise exception 'POST_ROLLBACK_FAIL: security function checksum % not restored to original',
      v_fn_checksum_by_name;
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'POST_ROLLBACK_FAIL: migration ledger checksum mutated (%)', v_mig_checksum;
  end if;
  if v_admissions_present <> 3 then
    raise exception 'POST_ROLLBACK_FAIL: Admissions migrations missing (%/3)', v_admissions_present;
  end if;

  raise notice 'POST_ROLLBACK_OK baseline_restored (developer=NIKHILESH)';
end $$;

commit;

select
  'PERMANENT_QA_ROLLBACK_PASS' as result,
  'NIKHILESH' as developer,
  'wfjfqrhrvfxhtehipnwv' as qa_project,
  3208::bigint as memberships,
  33::bigint as faculty_assignments_total,
  31::bigint as faculty_assignments_active,
  3007::bigint as enrolments_active,
  now() as verified_at;

