-- =============================================================================
-- ISSM-OS - ACADEMICS FINAL PERMANENT QA INSTALLATION
-- Developer: NIKHILESH
-- QA project: wfjfqrhrvfxhtehipnwv
-- Production: ulfpefapjpglqrqbmgxp - STRICTLY PROHIBITED
-- Prepared: 2026-12-12
--
-- AUTHORIZATION: Permanent QA installation explicitly authorized after
-- Student RLS / CONSOLIDATED / DOCUMENT_COMPLIANCE rollback validations PASS
-- and independent ChatGPT post-rollback verification PASS (12 Dec 2026).
--
-- CONTENT (dependency order):
--   1) Eight validated security function corrections
--   2) Non-recursive Student own-enrolment RLS correction
--   3) Exactly five TEST scope memberships
--   4) Exactly two Dual-Faculty teaching assignments
--   5) Document Compliance installation
--
-- EXCLUDES: Atomic Timetable RPC; temporary auth probes; validation-only
-- fixtures; migration ledger registration; Production.
--
-- CONTRACT: one BEGIN … mandatory assertions … COMMIT.
-- Sources (validated 12 Dec 2026 local files):
--   ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql
--   STUDENT_OWN_ENROLMENT_SCOPE_GUARD_FORWARD.sql
--   QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql
--   DOCUMENT_COMPLIANCE_FORWARD.sql
-- =============================================================================

begin;

-- =============================================================================
-- PRE-INSTALLATION ASSERTIONS (abort before any mutation)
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
  v_fn_checksum_by_sig text;
  v_mig_checksum text;
  v_admissions_present integer;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_legacy_guard boolean;
  v_atomic_exists boolean;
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

  select md5(string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text))
    into v_fn_checksum_by_sig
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

  v_atomic_exists := to_regprocedure(
    'public.save_timetable_slot_with_faculty_assignment(uuid,uuid,uuid,smallint,date,time without time zone,time without time zone,date,date,boolean,text)'
  ) is not null;

  raise notice 'PRE_INSTALL memberships=% assignments_total=% assignments_active=% enrolments=%',
    v_memberships, v_assignments_total, v_assignments_active, v_enrolments;
  raise notice 'PRE_INSTALL assessments=% attendance_sessions=%',
    v_assessments, v_attendance_sessions;
  raise notice 'PRE_INSTALL fn_checksum_by_proname=% fn_checksum_by_signature=%',
    v_fn_checksum_by_name, v_fn_checksum_by_sig;
  raise notice 'PRE_INSTALL migration_ledger_checksum=% admissions=%/3',
    v_mig_checksum, v_admissions_present;

  if v_memberships <> 3208 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 3208 memberships, got %', v_memberships;
  end if;
  if v_assignments_total <> 33 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 33 faculty_assignments, got %', v_assignments_total;
  end if;
  if v_assignments_active <> 31 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 31 ACTIVE faculty_assignments, got %', v_assignments_active;
  end if;
  if v_enrolments <> 3007 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 3007 ACTIVE enrolments, got %', v_enrolments;
  end if;
  if v_assessments <> 1 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 1 assessment, got %', v_assessments;
  end if;
  if v_attendance_sessions <> 5 then
    raise exception 'PRE_INSTALL_FAIL: expected exactly 5 attendance sessions, got %', v_attendance_sessions;
  end if;
  if v_fn_checksum_by_name is distinct from '01e690051d46f55038fb8cc69cddfd2f'
     and v_fn_checksum_by_sig is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_name is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_sig is distinct from '01e690051d46f55038fb8cc69cddfd2f' then
    raise exception 'PRE_INSTALL_FAIL: unexpected original security function checksums name=% sig=%',
      v_fn_checksum_by_name, v_fn_checksum_by_sig;
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'PRE_INSTALL_FAIL: unexpected migration ledger checksum % (expected 3e0b019748a62932aa39e04f1384f67f)',
      v_mig_checksum;
  end if;
  if v_admissions_present <> 3 then
    raise exception 'PRE_INSTALL_FAIL: Admissions migrations not all present (%/3)', v_admissions_present;
  end if;
  if v_target_memberships <> 0 then
    raise exception 'PRE_INSTALL_FAIL: target memberships already present (%)', v_target_memberships;
  end if;
  if v_dual_assigns <> 0 then
    raise exception 'PRE_INSTALL_FAIL: dual faculty assignment IDs already present (%)', v_dual_assigns;
  end if;
  if not v_legacy_guard then
    raise exception 'PRE_INSTALL_FAIL: legacy student_academic_enrolments_scope_guard (FOR ALL) missing';
  end if;
  if to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is not null then
    raise exception 'PRE_INSTALL_FAIL: student_can_select_own_enrolment already present';
  end if;
  if to_regclass('public.academic_document_requirements') is not null
     or to_regclass('public.academic_document_submissions') is not null
     or to_regclass('public.academic_document_review_events') is not null then
    raise exception 'PRE_INSTALL_FAIL: Document Compliance tables already present';
  end if;
  if v_atomic_exists then
    raise exception 'PRE_INSTALL_FAIL: Atomic Timetable RPC unexpectedly present (out of scope)';
  end if;

  raise notice 'PRE_INSTALL_OK baseline_verified (developer=NIKHILESH)';
end $$;

-- =============================================================================
-- PART 1 - EIGHT SECURITY FUNCTION CORRECTIONS
-- Source: ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql (validated)
-- =============================================================================
-- =============================================================================
-- ISSM-OS — ACADEMICS P0 SECURITY FUNCTIONS (FORWARD SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE FORWARD PROPOSAL — NOT EXECUTED BY THIS AGENT.
-- Review & execution gate: ChatGPT / DB Owner.
--
-- Design & Security Guarantees:
--   1. Pre-flight DO-block guards verify all 8 target signatures and required
--      security helpers exist before modifying any function.
--   2. Every boolean predicate is fail-closed with explicit COALESCE(..., false).
--   3. Preserves exact function signatures and EXECUTE ACLs.
--   4. Notification recipient selection enforces:
--        - Exact compatible scope match between assignment and enrolment
--          (prevents cross-TEST leakage even when actor belongs to multiple TEST scopes)
--        - Recipient users.data_class matched to assignment scope kind (REAL vs TEST)
--        - Recipient institution match and ACTIVE user_campus_access effective window
--          (effective_from <= now() and (effective_to is null or effective_to >= now()))
--   5. Attendance Staff/Faculty authorization enforces active user, ACADEMICS module,
--      institution, section campus access, operational scope, and Faculty active
--      assignment / class-teacher effective date & compatible scope.
--   6. Assessment & Marks helpers enforce active user, ACADEMICS module, section
--      hierarchy + campus access, and operational_scope_visible on target rows.
--   7. Document Coordinator helper enforces active user, ACADEMICS module, section
--      campus access, and operational_scope_visible. Document-level RLS & storage
--      path authorization remain enforced by existing academic_documents & storage
--      policies (verified in Section B audit notes).
--   8. Zero notification fanout, email, WhatsApp, push, or historical replay.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PRE-FLIGHT SCHEMA & SIGNATURE GUARD
-- Aborts immediately if any target function signature or required helper drifted.
-- -----------------------------------------------------------------------------
do $$
declare
  v_missing text[];
  v_sig text;
  v_required text[] := array[
    'public.notification_caller_can_manage_assignments(uuid[])',
    'public.notification_assignment_recipients(uuid)',
    'public.academic_attendance_can_staff_access_session(uuid)',
    'public.academic_attendance_can_mark_draft_session(uuid)',
    'public.faculty_has_subject_assignment_for_date(uuid,uuid,uuid,uuid,uuid,date)',
    'public.academic_assessment_require_mutate_auth(uuid,uuid,uuid,uuid,uuid,date,boolean)',
    'public.academic_marks_lock_completed_assessment(uuid)',
    'public.academic_documents_coordinator_can_access_owner(text,uuid)',
    'public.current_app_user_is_active()',
    'public.current_app_user_institution_id()',
    'public.current_user_has_module(text)',
    'public.current_app_user_has_campus_access(uuid)',
    'public.operational_scope_visible(uuid)',
    'public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)',
    'public.coordinator_has_scope(uuid,uuid,uuid,uuid)',
    'public.is_academic_admin()',
    'public.is_faculty_coordinator()'
  ];
begin
  foreach v_sig in array v_required loop
    if to_regprocedure(v_sig) is null then
      v_missing := array_append(v_missing, v_sig);
    end if;
  end loop;

  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'P0_PREFLIGHT_MISSING_FUNCTIONS: %', array_to_string(v_missing, ', ');
  end if;

  -- Log live pre-change definition hashes & ACLs for operator audit record
  raise notice 'P0_PREFLIGHT_SNAPSHOT_BEGIN (developer=NIKHILESH)';
  for v_sig in
    select format(
      'fn=%s | owner=%s | md5=%s | acl=%s',
      p.oid::regprocedure::text,
      p.proowner::regrole::text,
      md5(pg_get_functiondef(p.oid)),
      coalesce(array_to_string(p.proacl, ', '), '<DEFAULT>')
    )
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
      )
    order by p.proname
  loop
    raise notice '%', v_sig;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 1. notification_caller_can_manage_assignments(uuid[])
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.notification_caller_can_manage_assignments(p_assignment_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and p_assignment_ids is not null
    and coalesce(cardinality(p_assignment_ids), 0) > 0
    and (
      coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false)
    )
    and not exists (
      select 1
      from unnest(p_assignment_ids) as aid(id)
      left join public.faculty_assignments a on a.id = aid.id
      left join public.sections s on s.id = a.section_id
      where aid.id is null
         or a.id is null
         or s.id is null
         or a.institution_id is distinct from public.current_app_user_institution_id()
         or s.institution_id is distinct from public.current_app_user_institution_id()
         or not coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
         or not coalesce(public.operational_scope_visible(a.scope_id), false)
         or (
           not coalesce(public.is_academic_admin(), false)
           and not coalesce(
             public.coordinator_has_scope(
               a.programme_id,
               a.batch_id,
               a.semester_id,
               a.section_id
             ),
             false
           )
         )
    ),
    false
  );
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. notification_assignment_recipients(uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
--    Enforces exact scope parity (e.scope_id IS NOT DISTINCT FROM a.scope_id),
--    recipient data_class matching scope kind (REAL vs TEST), institution parity,
--    and effective-dated ACTIVE user_campus_access.
--    IMPORTANT: Does NOT require students/faculty recipients to hold staff-style
--    data_scope_memberships rows in the shared TEST scope, so legitimate
--    benchmark TEST students enrolled in the matching scope are preserved while
--    cross-scope and REAL/TEST leakage remains strictly blocked.
-- -----------------------------------------------------------------------------
create or replace function public.notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (
  user_id uuid,
  to_email text,
  kind text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with assignment as (
    select
      a.id,
      a.institution_id,
      a.faculty_profile_id,
      a.programme_id,
      a.batch_id,
      a.semester_id,
      a.section_id,
      a.scope_id,
      s.campus_id,
      coalesce(ds.kind, 'REAL') as scope_kind
    from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    left join public.data_scopes ds on ds.id = a.scope_id
    where p_faculty_assignment_id is not null
      and auth.uid() is not null
      and coalesce(public.current_app_user_is_active(), false)
      and coalesce(public.current_user_has_module('ACADEMICS'), false)
      and a.id = p_faculty_assignment_id
      and a.status = 'ACTIVE'
      and a.institution_id = public.current_app_user_institution_id()
      and s.institution_id = public.current_app_user_institution_id()
      and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
      and coalesce(public.operational_scope_visible(a.scope_id), false)
  )
  select u.id, u.email, 'FACULTY'::text
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
    and fp.status = 'ACTIVE'
    and u.institution_id = a.institution_id
    and coalesce(u.data_class, 'UNKNOWN') = a.scope_kind
    and exists (
      select 1
      from public.user_campus_access uca
      where uca.user_id = u.id
        and uca.institution_id = a.institution_id
        and uca.campus_id = a.campus_id
        and uca.status = 'ACTIVE'
        and uca.effective_from <= now()
        and (uca.effective_to is null or uca.effective_to >= now())
    )
  union
  select distinct u.id, u.email, 'STUDENT'::text
  from assignment a
  join public.student_academic_enrolments e
    on e.status = 'ACTIVE'
   and e.institution_id = a.institution_id
   and e.programme_id = a.programme_id
   and e.batch_id = a.batch_id
   and e.semester_id = a.semester_id
   and e.section_id = a.section_id
   and e.scope_id is not distinct from a.scope_id
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  where u.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.institution_id = a.institution_id
    and coalesce(u.data_class, 'UNKNOWN') = a.scope_kind
    and exists (
      select 1
      from public.user_campus_access uca
      where uca.user_id = u.id
        and uca.institution_id = a.institution_id
        and uca.campus_id = a.campus_id
        and uca.status = 'ACTIVE'
        and uca.effective_from <= now()
        and (uca.effective_to is null or uca.effective_to >= now())
    );
$$;

revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. academic_attendance_can_staff_access_session(uuid)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_session_id is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and exists (
      select 1
      from public.academic_attendance_sessions s
      join public.sections sec on sec.id = s.section_id
      where s.id = p_session_id
        and s.institution_id = public.current_app_user_institution_id()
        and sec.institution_id = public.current_app_user_institution_id()
        and coalesce(public.current_app_user_has_campus_access(sec.campus_id), false)
        and coalesce(public.operational_scope_visible(s.scope_id), false)
        and (
          coalesce(public.is_academic_admin(), false)
          or (
            coalesce(public.is_faculty_coordinator(), false)
            and coalesce(
              public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id),
              false
            )
          )
          or (
            coalesce(
              public.academic_attendance_faculty_can_access(
                s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
              ),
              false
            )
            and (
              (
                s.mode = 'PERIOD_WISE'
                and coalesce(
                  public.faculty_has_subject_assignment_for_date(
                    s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
                  ),
                  false
                )
              )
              or (
                s.mode = 'TWICE_DAILY'
                and (
                  exists (
                    select 1
                    from public.faculty_assignments fa
                    where fa.faculty_profile_id = public.current_faculty_profile_id()
                      and fa.institution_id = s.institution_id
                      and fa.status = 'ACTIVE'
                      and fa.programme_id = s.programme_id
                      and fa.batch_id = s.batch_id
                      and fa.semester_id = s.semester_id
                      and fa.section_id = s.section_id
                      and fa.effective_from <= s.attendance_date
                      and (fa.effective_to is null or fa.effective_to >= s.attendance_date)
                      and coalesce(public.operational_scope_visible(fa.scope_id), false)
                      and fa.scope_id is not distinct from s.scope_id
                  )
                  or (
                    coalesce(
                      public.faculty_is_active_class_teacher_for_section(
                        s.programme_id, s.batch_id, s.semester_id, s.section_id, s.attendance_date
                      ),
                      false
                    )
                    and exists (
                      select 1
                      from public.section_class_teacher_assignments cta
                      where cta.section_id = s.section_id
                        and cta.faculty_user_id = auth.uid()
                        and cta.institution_id = s.institution_id
                        and cta.status = 'ACTIVE'
                        and coalesce(public.operational_scope_visible(cta.scope_id), false)
                        and cta.scope_id is not distinct from s.scope_id
                    )
                  )
                )
              )
            )
          )
        )
    ),
    false
  );
$$;

revoke all on function public.academic_attendance_can_staff_access_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_staff_access_session(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. academic_attendance_can_mark_draft_session(uuid)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_session_id is not null
    and exists (
      select 1
      from public.academic_attendance_sessions s
      where s.id = p_session_id
        and s.status = 'DRAFT'
        and coalesce(public.academic_attendance_can_staff_access_session(s.id), false)
    ),
    false
  );
$$;

revoke all on function public.academic_attendance_can_mark_draft_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_mark_draft_session(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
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
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_programme_id is not null
    and p_batch_id is not null
    and p_semester_id is not null
    and p_section_id is not null
    and p_subject_id is not null
    and p_on_date is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and exists (
      select 1
      from public.faculty_assignments a
      join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      join public.sections s on s.id = a.section_id
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.status = 'ACTIVE'
        and fp.status = 'ACTIVE'
        and a.institution_id = public.current_app_user_institution_id()
        and s.institution_id = public.current_app_user_institution_id()
        and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
        and coalesce(public.operational_scope_visible(a.scope_id), false)
        and a.programme_id = p_programme_id
        and a.batch_id = p_batch_id
        and a.semester_id = p_semester_id
        and a.section_id = p_section_id
        and a.subject_id = p_subject_id
        and a.effective_from <= p_on_date
        and (a.effective_to is null or a.effective_to >= p_on_date)
    ),
    false
  );
$$;

revoke all on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon;
grant execute on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  to authenticated;

-- -----------------------------------------------------------------------------
-- 6. academic_assessment_require_mutate_auth(...)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
-- -----------------------------------------------------------------------------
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
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_section_campus uuid;
begin
  if auth.uid() is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or not coalesce(public.current_user_has_module('ACADEMICS'), false)
     or p_programme_id is null
     or p_batch_id is null
     or p_semester_id is null
     or p_section_id is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  select s.campus_id
    into v_section_campus
  from public.sections s
  join public.batches b on b.id = s.batch_id
  where s.id = p_section_id
    and s.institution_id = v_inst
    and s.batch_id = p_batch_id
    and s.semester_id = p_semester_id
    and b.programme_id = p_programme_id;

  if not found or not coalesce(public.current_app_user_has_campus_access(v_section_campus), false) then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  if coalesce(public.is_academic_admin(), false) then
    return;
  end if;

  if coalesce(public.is_faculty_coordinator(), false)
     and coalesce(
       public.coordinator_has_scope(p_programme_id, p_batch_id, p_semester_id, p_section_id),
       false
     ) then
    return;
  end if;

  if coalesce(p_allow_faculty, false)
     and coalesce(
       public.faculty_has_subject_assignment_for_date(
         p_programme_id,
         p_batch_id,
         p_semester_id,
         p_section_id,
         p_subject_id,
         p_on_date
       ),
       false
     ) then
    return;
  end if;

  raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_assessment_require_mutate_auth(uuid, uuid, uuid, uuid, uuid, date, boolean)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. academic_marks_lock_completed_assessment(uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
--    Enforces active user, ACADEMICS module, section campus access, role/mapping
--    authorization, and operational_scope_visible(v_row.scope_id) BEFORE locking.
-- -----------------------------------------------------------------------------
create or replace function public.academic_marks_lock_completed_assessment(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_assessments;
  v_campus uuid;
  v_on_date date;
begin
  if auth.uid() is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or not coalesce(public.current_user_has_module('ACADEMICS'), false)
     or p_assessment_id is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  select a.*
    into v_row
  from public.academic_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  select s.campus_id
    into v_campus
  from public.sections s
  where s.id = v_row.section_id
    and s.institution_id = v_inst;

  if not found
     or not coalesce(public.current_app_user_has_campus_access(v_campus), false)
     or not coalesce(public.operational_scope_visible(v_row.scope_id), false) then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  v_on_date := coalesce(
    public.academic_assessment_civil_date(v_inst, v_row.starts_at),
    current_date
  );

  if not (
    coalesce(public.is_academic_admin(), false)
    or (
      coalesce(public.is_faculty_coordinator(), false)
      and coalesce(
        public.coordinator_has_scope(
          v_row.programme_id, v_row.batch_id, v_row.semester_id, v_row.section_id
        ),
        false
      )
    )
    or coalesce(
      public.faculty_has_subject_assignment_for_date(
        v_row.programme_id,
        v_row.batch_id,
        v_row.semester_id,
        v_row.section_id,
        v_row.subject_id,
        v_on_date
      ),
      false
    )
  ) then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_row.status <> 'COMPLETED' then
    raise exception 'MARKS_ASSESSMENT_NOT_COMPLETED' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

revoke all on function public.academic_marks_lock_completed_assessment(uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. academic_documents_coordinator_can_access_owner(text, uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
-- -----------------------------------------------------------------------------
create or replace function public.academic_documents_coordinator_can_access_owner(
  p_owner_type text,
  p_owner_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_owner_profile_id is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and coalesce(public.is_faculty_coordinator(), false)
    and (
      (
        p_owner_type = 'STUDENT'
        and exists (
          select 1
          from public.student_academic_enrolments e
          join public.sections s on s.id = e.section_id
          where e.student_profile_id = p_owner_profile_id
            and e.institution_id = public.current_app_user_institution_id()
            and s.institution_id = public.current_app_user_institution_id()
            and e.status = 'ACTIVE'
            and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
            and coalesce(public.operational_scope_visible(e.scope_id), false)
            and coalesce(
              public.coordinator_has_scope(
                e.programme_id,
                e.batch_id,
                e.semester_id,
                e.section_id
              ),
              false
            )
        )
      )
      or (
        p_owner_type = 'FACULTY'
        and exists (
          select 1
          from public.faculty_assignments a
          join public.sections s on s.id = a.section_id
          where a.faculty_profile_id = p_owner_profile_id
            and a.institution_id = public.current_app_user_institution_id()
            and s.institution_id = public.current_app_user_institution_id()
            and a.status = 'ACTIVE'
            and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
            and coalesce(public.operational_scope_visible(a.scope_id), false)
            and coalesce(
              public.coordinator_has_scope(
                a.programme_id,
                a.batch_id,
                a.semester_id,
                a.section_id
              ),
              false
            )
        )
      )
    ),
    false
  );
$$;

revoke all on function public.academic_documents_coordinator_can_access_owner(text, uuid)
  from public, anon, authenticated;

-- =============================================================================
-- PART 2 - STUDENT OWN-ENROLMENT RLS (NON-RECURSIVE)
-- Source: STUDENT_OWN_ENROLMENT_SCOPE_GUARD_FORWARD.sql (validated)
-- =============================================================================
-- =============================================================================
-- ISSM-OS — STUDENT OWN-ENROLMENT SCOPE GUARD (SELECT) CORRECTION
-- FORWARD SQL (APPROVAL-GATED) — NON-RECURSIVE
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-12
--
-- STATUS: EXECUTABLE FORWARD PROPOSAL — NOT EXECUTED BY THIS AGENT.
-- Gate: STUDENT_RLS_ROLLBACK_ONLY_TEST.sql must PASS before any permanent apply.
--
-- Root-cause (QA 42P17):
--   Invoker EXISTS(select … from sections) inside enrolment RESTRICTIVE SELECT
--   re-entered sections_select_linked, which EXISTS back into
--   student_academic_enrolments → infinite recursion.
--
-- Correction:
--   1) SECURITY DEFINER helper student_can_select_own_enrolment(...) that uses
--      only audited definer helpers + direct data_scopes read (no invoker
--      sections/student_profiles lookups).
--   2) RESTRICTIVE SELECT = operational_scope_visible OR that helper.
--   3) RESTRICTIVE INSERT/UPDATE/DELETE = operational_scope_visible only.
--
-- Non-goals: do not change operational_scope_visible; do not grant ~3000
-- Student scope memberships; do not weaken staff/write paths.
-- =============================================================================

do $$
begin
  if to_regclass('public.student_academic_enrolments') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ABORT: student_academic_enrolments missing';
  end if;
  if to_regprocedure('public.operational_scope_visible(uuid)') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ABORT: operational_scope_visible missing';
  end if;
  if to_regprocedure('public.current_student_profile_id()') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ABORT: current_student_profile_id missing';
  end if;
  if to_regprocedure('public.current_app_user_data_class()') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ABORT: current_app_user_data_class missing';
  end if;
  if to_regprocedure('public.academic_enrolment_section_campus_visible(uuid)') is null then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ABORT: academic_enrolment_section_campus_visible missing';
  end if;
end $$;

-- Narrow SECURITY DEFINER predicate: ownership + institution + campus + REAL/TEST.
-- Intentionally does NOT call invoker-visible sections/student_profiles queries.
create or replace function public.student_can_select_own_enrolment(
  p_student_profile_id uuid,
  p_institution_id uuid,
  p_section_id uuid,
  p_scope_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_student_profile_id is not null
    and p_institution_id is not null
    and p_section_id is not null
    and coalesce((select public.current_app_user_is_active()), false)
    and (select public.current_student_profile_id()) is not null
    and p_student_profile_id = (select public.current_student_profile_id())
    and p_institution_id = (select public.current_app_user_institution_id())
    and coalesce((select public.academic_enrolment_section_campus_visible(p_section_id)), false)
    and (
      (
        p_scope_id is null
        and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST'
      )
      or exists (
        select 1
        from public.data_scopes s
        where s.id = p_scope_id
          and s.institution_id = (select public.current_app_user_institution_id())
          and (
            (
              s.kind = 'TEST'
              and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') = 'TEST'
            )
            or (
              s.kind = 'REAL'
              and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST'
            )
          )
      )
    ),
    false
  );
$$;

comment on function public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid) is
  'Non-recursive Student own-enrolment SELECT predicate. Uses SECURITY DEFINER helpers only; does not grant staff scope membership bypass. developer=NIKHILESH';

alter function public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid) owner to postgres;
revoke all on function public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid) from public;
revoke all on function public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid) from anon;
grant execute on function public.student_can_select_own_enrolment(uuid, uuid, uuid, uuid) to authenticated;

drop policy if exists student_academic_enrolments_scope_guard
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_select
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_insert
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_update
  on public.student_academic_enrolments;
drop policy if exists student_academic_enrolments_scope_guard_delete
  on public.student_academic_enrolments;

create policy student_academic_enrolments_scope_guard_select
on public.student_academic_enrolments
as restrictive
for select
to authenticated
using (
  (select public.operational_scope_visible(scope_id))
  or (
    select public.student_can_select_own_enrolment(
      student_profile_id,
      institution_id,
      section_id,
      scope_id
    )
  )
);

comment on policy student_academic_enrolments_scope_guard_select
  on public.student_academic_enrolments is
  'RESTRICTIVE SELECT: staff via operational_scope_visible; Student own-enrolment via non-recursive student_can_select_own_enrolment (developer=NIKHILESH).';

create policy student_academic_enrolments_scope_guard_insert
on public.student_academic_enrolments
as restrictive
for insert
to authenticated
with check (
  (select public.operational_scope_visible(scope_id))
);

create policy student_academic_enrolments_scope_guard_update
on public.student_academic_enrolments
as restrictive
for update
to authenticated
using (
  (select public.operational_scope_visible(scope_id))
)
with check (
  (select public.operational_scope_visible(scope_id))
);

create policy student_academic_enrolments_scope_guard_delete
on public.student_academic_enrolments
as restrictive
for delete
to authenticated
using (
  (select public.operational_scope_visible(scope_id))
);

do $$
declare
  v_fn_ok boolean;
  v_select_ok boolean;
  v_insert_ok boolean;
  v_update_ok boolean;
  v_delete_ok boolean;
  v_legacy_gone boolean;
begin
  v_fn_ok := to_regprocedure(
    'public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)'
  ) is not null;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_select'
      and cmd = 'SELECT'
      and permissive = 'RESTRICTIVE'
  ) into v_select_ok;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_insert'
      and cmd = 'INSERT'
      and permissive = 'RESTRICTIVE'
  ) into v_insert_ok;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_update'
      and cmd = 'UPDATE'
      and permissive = 'RESTRICTIVE'
  ) into v_update_ok;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_delete'
      and cmd = 'DELETE'
      and permissive = 'RESTRICTIVE'
  ) into v_delete_ok;

  select not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
  ) into v_legacy_gone;

  if not (v_fn_ok and v_select_ok and v_insert_ok and v_update_ok and v_delete_ok and v_legacy_gone) then
    raise exception 'STUDENT_OWN_ENROLMENT_FORWARD_ASSERT_FAIL: helper/policies incomplete';
  end if;

  raise notice 'STUDENT_OWN_ENROLMENT_SCOPE_GUARD_FORWARD_OK non-recursive (developer=NIKHILESH)';
end $$;

-- =============================================================================
-- PART 3 - FIVE TEST MEMBERSHIPS + TWO FACULTY ASSIGNMENTS
-- Source: QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql (validated)
-- =============================================================================
-- =============================================================================
-- ISSM-OS — QA BENCHMARK MEMBERSHIPS (5 TEST ACCOUNTS) & DUAL-FACULTY (2 ASSIGNMENTS)
-- FORWARD SQL (APPROVAL-GATED)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: APPROVAL-GATED FORWARD SQL — NOT EXECUTED BY THIS AGENT.
-- Prerequisites:
--   1. ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql applied & verified.
--   2. QA_BENCHMARK_ROLLBACK_ONLY_VALIDATION.sql executed with 0 assertion failures.
--
-- Operator Audit Convention:
--   Does NOT falsely attribute operator SQL changes to Dual Admin.
--   Uses created_by = NULL on faculty_assignments and writes explicit operator
--   audit_logs rows with actor_user_id = NULL, actor_role = 'SYSTEM', and
--   reason/metadata citing developer=NIKHILESH.
-- =============================================================================

do $$
declare
  v_inst uuid := '6131c818-b55b-4ca1-9c48-0d885c32bc8d';
  v_scope uuid := 'd07dacda-7652-44d6-bcb8-7f02320db5dc';
  v_alu_admin uuid := '05075f02-b8f7-4775-81fb-e0adf9ae2177';
  v_must_admin uuid := '67a379d7-47c5-46ad-9e48-a64ae7ed2038';
  v_dual_admin uuid := 'd9869427-a3be-4bd9-8d75-e02e11ce2c3a';
  v_dual_coord uuid := '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2';
  v_dual_fac_user uuid := '890d911f-712f-466b-a53e-96bfc64ef1c1';
  v_dual_fac_profile uuid := 'ddcfc5a0-7f50-4296-9d69-e25436f82d8a';
  v_alu_assign_id uuid := '20261211-0001-4000-8000-000000000001';
  v_must_assign_id uuid := '20261211-0002-4000-8000-000000000002';
  v_cnt integer;
begin
  -- 1. Strict pre-flight checks (abort on any unexpected state — NO ON CONFLICT)
  if not exists (
    select 1 from public.data_scopes
    where id = v_scope and institution_id = v_inst and kind = 'TEST'
  ) then
    raise exception 'ABORT: benchmark TEST scope % missing or not TEST', v_scope;
  end if;

  select count(*) into v_cnt
  from public.users
  where id in (v_alu_admin, v_must_admin, v_dual_admin, v_dual_coord, v_dual_fac_user)
    and institution_id = v_inst
    and status = 'ACTIVE'
    and data_class = 'TEST';
  if v_cnt <> 5 then
    raise exception 'ABORT: expected 5 ACTIVE TEST users, found %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.data_scope_memberships
  where scope_id = v_scope
    and user_id in (v_alu_admin, v_must_admin, v_dual_admin, v_dual_coord, v_dual_fac_user);
  if v_cnt <> 0 then
    raise exception 'ABORT: % unexpected existing target membership(s) found in scope %', v_cnt, v_scope;
  end if;

  if exists (
    select 1 from public.faculty_assignments where id in (v_alu_assign_id, v_must_assign_id)
  ) then
    raise exception 'ABORT: deterministic dual-faculty assignment ID already exists';
  end if;

  if not exists (
    select 1 from public.faculty_profiles
    where id = v_dual_fac_profile and user_id = v_dual_fac_user and institution_id = v_inst and status = 'ACTIVE'
  ) then
    raise exception 'ABORT: dual-faculty profile % not eligible', v_dual_fac_profile;
  end if;

  -- 2. Insert ONLY the 5 exact TEST memberships into public.data_scope_memberships
  insert into public.data_scope_memberships (scope_id, user_id)
  values
    (v_scope, v_alu_admin),
    (v_scope, v_must_admin),
    (v_scope, v_dual_admin),
    (v_scope, v_dual_coord),
    (v_scope, v_dual_fac_user);

  -- 3. Insert ONLY the 2 deterministic Dual-Faculty assignments (ALU + MUST)
  insert into public.faculty_assignments (
    id, institution_id, faculty_profile_id,
    programme_id, batch_id, semester_id, section_id, subject_id,
    status, effective_from, effective_to, scope_id, change_reason, created_by
  )
  values
    (
      v_alu_assign_id, v_inst, v_dual_fac_profile,
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      'd68030f0-21ad-4cb5-a60e-a0c39b246883',
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      'ACTIVE', current_date, null, v_scope,
      'QA approved dual-campus faculty benchmark assignment (ALU) [developer=NIKHILESH]',
      null
    ),
    (
      v_must_assign_id, v_inst, v_dual_fac_profile,
      'fe689209-ac38-4e5c-9382-c22b32979b27',
      'c8bbcf7f-c49a-4f72-9084-0f39294ded91',
      '87d487d7-1b61-4ea3-85d1-a790c051e9c3',
      '65ecda6e-2a53-436b-8920-c8b9bc9b10e2',
      'd8f18802-43ac-44eb-abf6-274dcdf3049b',
      'ACTIVE', current_date, null, v_scope,
      'QA approved dual-campus faculty benchmark assignment (MUST) [developer=NIKHILESH]',
      null
    );

  -- 4. Operator audit log (valid operator convention; never attributed to Dual Admin)
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  )
  values (
    v_inst,
    null,
    'SYSTEM',
    'QA_BENCHMARK_TEST_SCOPE_AND_FACULTY_GRANTED',
    'DATA_SCOPE',
    v_scope,
    null,
    jsonb_build_object(
      'scope_id', v_scope,
      'member_user_ids', jsonb_build_array(v_alu_admin, v_must_admin, v_dual_admin, v_dual_coord, v_dual_fac_user),
      'faculty_assignment_ids', jsonb_build_array(v_alu_assign_id, v_must_assign_id)
    ),
    'Approved QA benchmark TEST scope memberships (5 accounts) and Dual-Faculty assignments (2 rows) by developer NIKHILESH',
    jsonb_build_object('developer', 'NIKHILESH', 'environment', 'QA_ONLY', 'project_ref', 'wfjfqrhrvfxhtehipnwv')
  );
end $$;

-- =============================================================================
-- PART 4 - DOCUMENT COMPLIANCE
-- Source: DOCUMENT_COMPLIANCE_FORWARD.sql (validated via rollback-only PASS)
-- =============================================================================
-- =============================================================================
-- ISSM-OS — DOCUMENT COMPLIANCE PERMANENT QA FORWARD (approval-gated)
-- Developer: NIKHILESH | QA wfjfqrhrvfxhtehipnwv | Production FORBIDDEN
-- Inlines: 20261023090000 + 20261023091500 + 20261023093000 + scope guard reapply
-- =============================================================================
do $$
begin
  if to_regclass('public.academic_document_requirements') is not null
     or to_regclass('public.academic_document_submissions') is not null then
    raise exception 'DOCUMENT_COMPLIANCE_FORWARD_ABORT: tables already exist';
  end if;
  if to_regprocedure('public.operational_scope_visible(uuid)') is null then
    raise exception 'DOCUMENT_COMPLIANCE_FORWARD_ABORT: operational_scope_visible missing';
  end if;
end $$;

-- === migration 20261023090000 ===
-- ISSM College OS
-- E4: Student Document Compliance (requirements, submissions, review events).
-- Additive / backward-compatible. Preserves academic_documents repository.
-- Does NOT touch Admissions document tables or admission-documents bucket.
-- Class Teacher review is intentionally NOT granted.

-- ===========================================================================
-- Helpers
-- ===========================================================================
create or replace function public.academic_compliance_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    when public.is_faculty_coordinator() then 'FACULTY_COORDINATOR'
    when public.current_faculty_profile_id() is not null then 'FACULTY'
    when public.current_student_profile_id() is not null then 'STUDENT'
    else null
  end;
$$;

revoke all on function public.academic_compliance_actor_role()
  from public, anon, authenticated;

create or replace function public.academic_compliance_write_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.academic_compliance_actor_role();
  if v_role is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    p_entity_type,
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_compliance_write_audit(text, text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- Coordinator may review a student when scoped to their ACTIVE enrolment.
create or replace function public.academic_compliance_coordinator_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = p_student_profile_id
        and e.institution_id = public.current_app_user_institution_id()
        and e.status = 'ACTIVE'
        and public.coordinator_has_scope(
          e.programme_id,
          e.batch_id,
          e.semester_id,
          e.section_id
        )
        and public.academic_enrolment_section_campus_visible(e.section_id)
    );
$$;

revoke all on function public.academic_compliance_coordinator_can_review_student(uuid)
  from public, anon, authenticated;

create or replace function public.academic_compliance_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and (
      public.is_academic_admin()
      or public.academic_compliance_coordinator_can_review_student(p_student_profile_id)
    );
$$;

revoke all on function public.academic_compliance_can_review_student(uuid)
  from public, anon;
grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

-- ===========================================================================
-- academic_document_requirements
-- ===========================================================================
create table public.academic_document_requirements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  title text not null,
  description text,
  category text not null,
  requirement_level text not null default 'REQUIRED',
  campus_id uuid references public.campuses (id) on delete restrict,
  programme_id uuid references public.programmes (id) on delete restrict,
  academic_year_id uuid references public.academic_years (id) on delete restrict,
  batch_id uuid references public.batches (id) on delete restrict,
  semester_id uuid references public.semesters (id) on delete restrict,
  section_id uuid references public.sections (id) on delete restrict,
  due_at timestamptz,
  allowed_mime_types text[] not null default array['application/pdf', 'image/jpeg', 'image/png'],
  max_file_size_bytes integer not null default 5242880,
  status text not null default 'ACTIVE',
  display_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  deactivated_at timestamptz,
  deactivated_by uuid references public.users (id) on delete restrict,
  constraint academic_document_requirements_title_check check (
    length(btrim(title)) > 0 and char_length(title) <= 200
  ),
  constraint academic_document_requirements_description_check check (
    description is null or char_length(description) <= 2000
  ),
  constraint academic_document_requirements_category_check check (
    category in (
      'STUDENT_CERTIFICATE',
      'STUDENT_ACADEMIC_RECORD',
      'STUDENT_SUPPORTING_FILE',
      'STUDENT_INSTITUTIONAL'
    )
  ),
  constraint academic_document_requirements_level_check check (
    requirement_level in ('REQUIRED', 'OPTIONAL')
  ),
  constraint academic_document_requirements_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint academic_document_requirements_mime_check check (
    cardinality(allowed_mime_types) > 0
    and allowed_mime_types <@ array['application/pdf', 'image/jpeg', 'image/png']::text[]
  ),
  constraint academic_document_requirements_size_check check (
    max_file_size_bytes >= 1 and max_file_size_bytes <= 5242880
  ),
  constraint academic_document_requirements_display_order_check check (display_order >= 0),
  constraint academic_document_requirements_inactive_fields_check check (
    (status = 'ACTIVE' and deactivated_at is null and deactivated_by is null)
    or (status = 'INACTIVE' and deactivated_at is not null and deactivated_by is not null)
  )
);

comment on table public.academic_document_requirements is
  'E4 Academics student document requirements. Soft deactivate only. Null scope = broader match.';

create unique index academic_document_requirements_id_institution_uidx
  on public.academic_document_requirements (id, institution_id);
create index academic_document_requirements_institution_status_idx
  on public.academic_document_requirements (institution_id, status, display_order);
create index academic_document_requirements_scope_idx
  on public.academic_document_requirements (
    institution_id, campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id
  );

create trigger academic_document_requirements_set_updated_at
before update on public.academic_document_requirements
for each row execute function public.set_updated_at();

-- Requirement matches a student's ACTIVE enrolment (null scope fields = any).
create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_document_requirements r
    join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (r.campus_id is null or r.campus_id = sec.campus_id)
      and (r.programme_id is null or r.programme_id = e.programme_id)
      and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
      and (r.batch_id is null or r.batch_id = e.batch_id)
      and (r.semester_id is null or r.semester_id = e.semester_id)
      and (r.section_id is null or r.section_id = e.section_id)
  );
$$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

alter table public.academic_document_requirements enable row level security;
alter table public.academic_document_requirements force row level security;
revoke all on table public.academic_document_requirements from public, anon, authenticated;
grant select on table public.academic_document_requirements to authenticated;

create policy academic_document_requirements_select_admin
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_requirements_select_coordinator
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_faculty_coordinator()
    and status = 'ACTIVE'
  );

create policy academic_document_requirements_select_student
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.current_student_profile_id() is not null
    and status = 'ACTIVE'
    and public.academic_document_requirement_matches_student(
      id,
      public.current_student_profile_id()
    )
  );

-- ===========================================================================
-- academic_document_submissions
-- ===========================================================================
create table public.academic_document_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  requirement_id uuid not null references public.academic_document_requirements (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  version integer not null default 1,
  is_current boolean not null default true,
  status text not null default 'UPLOADED',
  storage_path text not null,
  original_file_name text not null,
  mime_type text not null,
  file_size_bytes integer not null,
  review_reason text,
  uploaded_by uuid not null references public.users (id) on delete restrict,
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_document_submissions_requirement_institution_fkey
    foreign key (requirement_id, institution_id)
    references public.academic_document_requirements (id, institution_id)
    on delete restrict,
  constraint academic_document_submissions_student_institution_fkey
    foreign key (student_profile_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint academic_document_submissions_status_check check (
    status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  ),
  constraint academic_document_submissions_version_check check (version >= 1),
  constraint academic_document_submissions_size_check check (
    file_size_bytes > 0 and file_size_bytes <= 5242880
  ),
  constraint academic_document_submissions_mime_check check (
    mime_type in ('application/pdf', 'image/jpeg', 'image/png')
  ),
  constraint academic_document_submissions_path_not_blank check (length(btrim(storage_path)) > 0),
  constraint academic_document_submissions_name_check check (
    length(btrim(original_file_name)) > 0
    and char_length(original_file_name) <= 255
    and position('/' in original_file_name) = 0
  ),
  constraint academic_document_submissions_reason_check check (
    (
      status in ('REJECTED', 'CORRECTION_REQUIRED')
      and length(btrim(coalesce(review_reason, ''))) > 0
    )
    or (status not in ('REJECTED', 'CORRECTION_REQUIRED'))
  ),
  constraint academic_document_submissions_verified_check check (
    (status = 'VERIFIED' and reviewed_at is not null and reviewed_by is not null)
    or (status is distinct from 'VERIFIED')
  )
);

comment on table public.academic_document_submissions is
  'E4 versioned student compliance submissions in private academic-documents bucket.';

create unique index academic_document_submissions_id_institution_uidx
  on public.academic_document_submissions (id, institution_id);
create unique index academic_document_submissions_current_uidx
  on public.academic_document_submissions (requirement_id, student_profile_id)
  where is_current = true;
create unique index academic_document_submissions_version_uidx
  on public.academic_document_submissions (requirement_id, student_profile_id, version);
create unique index academic_document_submissions_storage_path_uidx
  on public.academic_document_submissions (storage_path);
create index academic_document_submissions_queue_idx
  on public.academic_document_submissions (institution_id, status, is_current, uploaded_at);
create index academic_document_submissions_student_idx
  on public.academic_document_submissions (student_profile_id, is_current);

create trigger academic_document_submissions_set_updated_at
before update on public.academic_document_submissions
for each row execute function public.set_updated_at();

alter table public.academic_document_submissions enable row level security;
alter table public.academic_document_submissions force row level security;
revoke all on table public.academic_document_submissions from public, anon, authenticated;
grant select on table public.academic_document_submissions to authenticated;

create policy academic_document_submissions_select_admin
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_submissions_select_coordinator
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.academic_compliance_coordinator_can_review_student(student_profile_id)
  );

create policy academic_document_submissions_select_student
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and student_profile_id = public.current_student_profile_id()
  );

-- ===========================================================================
-- academic_document_review_events (append-only)
-- ===========================================================================
create table public.academic_document_review_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  submission_id uuid not null references public.academic_document_submissions (id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text,
  actor_user_id uuid not null references public.users (id) on delete restrict,
  actor_role text,
  created_at timestamptz not null default now(),
  constraint academic_document_review_events_submission_institution_fkey
    foreign key (submission_id, institution_id)
    references public.academic_document_submissions (id, institution_id)
    on delete restrict,
  constraint academic_document_review_events_to_status_check check (
    to_status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  ),
  constraint academic_document_review_events_from_status_check check (
    from_status is null
    or from_status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  )
);

comment on table public.academic_document_review_events is
  'Append-only E4 compliance review history. No authenticated updates/deletes.';

create index academic_document_review_events_submission_idx
  on public.academic_document_review_events (submission_id, created_at desc);
create index academic_document_review_events_institution_idx
  on public.academic_document_review_events (institution_id, created_at desc);

alter table public.academic_document_review_events enable row level security;
alter table public.academic_document_review_events force row level security;
revoke all on table public.academic_document_review_events from public, anon, authenticated;
grant select on table public.academic_document_review_events to authenticated;

create policy academic_document_review_events_select_admin
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_review_events_select_coordinator
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.academic_document_submissions s
      where s.id = submission_id
        and s.institution_id = institution_id
        and public.academic_compliance_coordinator_can_review_student(s.student_profile_id)
    )
  );

create policy academic_document_review_events_select_student
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.academic_document_submissions s
      where s.id = submission_id
        and s.institution_id = institution_id
        and s.student_profile_id = public.current_student_profile_id()
    )
  );

-- ===========================================================================
-- Storage path helpers + hardened access (submissions namespace)
-- ===========================================================================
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

-- Replace repository storage access: tighten coordinator to scoped owner access.
-- Submissions: admin OR owning student OR scoped coordinator reviewer.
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

-- ===========================================================================
-- RPCs
-- ===========================================================================
create or replace function public.upsert_academic_document_requirement(
  p_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_requirement_level text,
  p_campus_id uuid,
  p_programme_id uuid,
  p_academic_year_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_due_at timestamptz,
  p_allowed_mime_types text[],
  p_max_file_size_bytes integer,
  p_display_order integer
)
returns public.academic_document_requirements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_category text := upper(nullif(btrim(coalesce(p_category, '')), ''));
  v_level text := upper(nullif(btrim(coalesce(p_requirement_level, '')), ''));
  v_mimes text[] := coalesce(p_allowed_mime_types, array['application/pdf', 'image/jpeg', 'image/png']);
  v_size integer := coalesce(p_max_file_size_bytes, 5242880);
  v_order integer := coalesce(p_display_order, 100);
  v_before public.academic_document_requirements%rowtype;
  v_row public.academic_document_requirements%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_description is not null and char_length(v_description) > 2000 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_category is null or v_category not in (
    'STUDENT_CERTIFICATE',
    'STUDENT_ACADEMIC_RECORD',
    'STUDENT_SUPPORTING_FILE',
    'STUDENT_INSTITUTIONAL'
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_level is null or v_level not in ('REQUIRED', 'OPTIONAL') then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if cardinality(v_mimes) = 0 or not (v_mimes <@ array['application/pdf', 'image/jpeg', 'image/png']::text[]) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_size < 1 or v_size > 5242880 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_order < 0 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  if p_campus_id is not null and not exists (
    select 1 from public.campuses c where c.id = p_campus_id and c.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_programme_id is not null and not exists (
    select 1 from public.programmes p where p.id = p_programme_id and p.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_academic_year_id is not null and not exists (
    select 1 from public.academic_years y where y.id = p_academic_year_id and y.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_batch_id is not null and not exists (
    select 1 from public.batches b
    where b.id = p_batch_id and b.institution_id = v_inst
      and (p_programme_id is null or b.programme_id = p_programme_id)
      and (p_academic_year_id is null or b.academic_year_id = p_academic_year_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_semester_id is not null and not exists (
    select 1 from public.semesters s
    where s.id = p_semester_id and s.institution_id = v_inst
      and (p_programme_id is null or s.programme_id = p_programme_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_section_id is not null and not exists (
    select 1 from public.sections sec
    where sec.id = p_section_id and sec.institution_id = v_inst
      and (p_batch_id is null or sec.batch_id = p_batch_id)
      and (p_semester_id is null or sec.semester_id = p_semester_id)
      and (p_campus_id is null or sec.campus_id = p_campus_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into public.academic_document_requirements (
      institution_id, title, description, category, requirement_level,
      campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id,
      due_at, allowed_mime_types, max_file_size_bytes, display_order,
      status, created_by, updated_by
    ) values (
      v_inst, v_title, v_description, v_category, v_level,
      p_campus_id, p_programme_id, p_academic_year_id, p_batch_id, p_semester_id, p_section_id,
      p_due_at, v_mimes, v_size, v_order,
      'ACTIVE', v_actor, v_actor
    )
    returning * into v_row;

    perform public.academic_compliance_write_audit(
      'ACADEMIC_DOCUMENT_REQUIREMENT_CREATED',
      'ACADEMIC_DOCUMENT_REQUIREMENT',
      v_row.id,
      null,
      to_jsonb(v_row),
      null
    );
    return v_row;
  end if;

  select * into v_before
  from public.academic_document_requirements
  where id = p_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'ACTIVE' then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  update public.academic_document_requirements
  set title = v_title,
      description = v_description,
      category = v_category,
      requirement_level = v_level,
      campus_id = p_campus_id,
      programme_id = p_programme_id,
      academic_year_id = p_academic_year_id,
      batch_id = p_batch_id,
      semester_id = p_semester_id,
      section_id = p_section_id,
      due_at = p_due_at,
      allowed_mime_types = v_mimes,
      max_file_size_bytes = v_size,
      display_order = v_order,
      updated_by = v_actor
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_REQUIREMENT_UPDATED',
    'ACADEMIC_DOCUMENT_REQUIREMENT',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer
) from public, anon;
grant execute on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer
) to authenticated;

create or replace function public.deactivate_academic_document_requirement(p_id uuid)
returns public.academic_document_requirements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_before public.academic_document_requirements%rowtype;
  v_row public.academic_document_requirements%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_document_requirements
  where id = p_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status = 'INACTIVE' then
    return v_before;
  end if;

  update public.academic_document_requirements
  set status = 'INACTIVE',
      deactivated_at = now(),
      deactivated_by = v_actor,
      updated_by = v_actor
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_REQUIREMENT_DEACTIVATED',
    'ACADEMIC_DOCUMENT_REQUIREMENT',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.deactivate_academic_document_requirement(uuid)
  from public, anon;
grant execute on function public.deactivate_academic_document_requirement(uuid)
  to authenticated;

create or replace function public.register_academic_document_submission(
  p_id uuid,
  p_requirement_id uuid,
  p_storage_path text,
  p_original_file_name text,
  p_mime_type text,
  p_file_size_bytes integer
)
returns public.academic_document_submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_student uuid := public.current_student_profile_id();
  v_req public.academic_document_requirements%rowtype;
  v_current public.academic_document_submissions%rowtype;
  v_next_version integer := 1;
  v_path text := nullif(btrim(coalesce(p_storage_path, '')), '');
  v_file_name text := nullif(btrim(coalesce(p_original_file_name, '')), '');
  v_mime text := nullif(btrim(coalesce(p_mime_type, '')), '');
  v_expected text;
  v_row public.academic_document_submissions%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_student is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_id is null or p_requirement_id is null then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_req
  from public.academic_document_requirements
  where id = p_requirement_id and institution_id = v_inst
  for share;
  if not found or v_req.status <> 'ACTIVE' then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.academic_document_requirement_matches_student(v_req.id, v_student) then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_file_name is null
     or char_length(v_file_name) > 255
     or position('/' in v_file_name) > 0 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_mime is null or not (v_mime = any (v_req.allowed_mime_types)) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > v_req.max_file_size_bytes then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_current
  from public.academic_document_submissions
  where requirement_id = p_requirement_id
    and student_profile_id = v_student
    and is_current = true
  for update;

  if found then
    if v_current.status in ('UPLOADED', 'UNDER_REVIEW') then
      raise exception 'COMPLIANCE_CONFLICT' using errcode = 'P0001';
    end if;
    if v_current.status = 'VERIFIED' then
      raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
    end if;
    v_next_version := v_current.version + 1;
    update public.academic_document_submissions
    set is_current = false
    where id = v_current.id;
  end if;

  v_expected :=
    v_inst::text || '/submissions/' || p_requirement_id::text || '/' || v_student::text
    || '/' || p_id::text || '/v' || v_next_version::text || '/' || v_file_name;

  if v_path is distinct from v_expected then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  insert into public.academic_document_submissions (
    id, institution_id, requirement_id, student_profile_id,
    version, is_current, status, storage_path, original_file_name,
    mime_type, file_size_bytes, uploaded_by, uploaded_at
  ) values (
    p_id, v_inst, p_requirement_id, v_student,
    v_next_version, true, 'UPLOADED', v_path, v_file_name,
    v_mime, p_file_size_bytes, v_actor, now()
  )
  returning * into v_row;

  insert into public.academic_document_review_events (
    institution_id, submission_id, from_status, to_status, reason, actor_user_id, actor_role
  ) values (
    v_inst, v_row.id, null, 'UPLOADED', null, v_actor, 'STUDENT'
  );

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_SUBMISSION_UPLOADED',
    'ACADEMIC_DOCUMENT_SUBMISSION',
    v_row.id,
    case when v_current.id is null then null else to_jsonb(v_current) end,
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.register_academic_document_submission(
  uuid, uuid, text, text, text, integer
) from public, anon;
grant execute on function public.register_academic_document_submission(
  uuid, uuid, text, text, text, integer
) to authenticated;

create or replace function public.transition_academic_document_submission(
  p_submission_id uuid,
  p_to_status text,
  p_reason text,
  p_expected_version integer
)
returns public.academic_document_submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_to text := upper(nullif(btrim(coalesce(p_to_status, '')), ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before public.academic_document_submissions%rowtype;
  v_row public.academic_document_submissions%rowtype;
  v_allowed boolean := false;
  v_role text;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_document_submissions
  where id = p_submission_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_before.is_current then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_expected_version is null or v_before.version is distinct from p_expected_version then
    raise exception 'COMPLIANCE_CONFLICT' using errcode = 'P0001';
  end if;
  if not public.academic_compliance_can_review_student(v_before.student_profile_id) then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_to = 'UNDER_REVIEW' and v_before.status = 'UPLOADED' then
    v_allowed := true;
  elsif v_to = 'VERIFIED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  elsif v_to = 'REJECTED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  elsif v_to = 'CORRECTION_REQUIRED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_to in ('REJECTED', 'CORRECTION_REQUIRED') and v_reason is null then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  v_role := public.academic_compliance_actor_role();

  update public.academic_document_submissions
  set status = v_to,
      review_reason = case
        when v_to in ('REJECTED', 'CORRECTION_REQUIRED') then v_reason
        else null
      end,
      reviewed_by = v_actor,
      reviewed_at = now()
  where id = p_submission_id and institution_id = v_inst
  returning * into v_row;

  insert into public.academic_document_review_events (
    institution_id, submission_id, from_status, to_status, reason, actor_user_id, actor_role
  ) values (
    v_inst, v_row.id, v_before.status, v_to, v_reason, v_actor, v_role
  );

  perform public.academic_compliance_write_audit(
    case
      when v_to = 'VERIFIED' then 'ACADEMIC_DOCUMENT_SUBMISSION_VERIFIED'
      when v_to = 'REJECTED' then 'ACADEMIC_DOCUMENT_SUBMISSION_REJECTED'
      when v_to = 'CORRECTION_REQUIRED' then 'ACADEMIC_DOCUMENT_SUBMISSION_CORRECTION_REQUIRED'
      else 'ACADEMIC_DOCUMENT_SUBMISSION_UNDER_REVIEW'
    end,
    'ACADEMIC_DOCUMENT_SUBMISSION',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );
  return v_row;
end;
$$;

revoke all on function public.transition_academic_document_submission(uuid, text, text, integer)
  from public, anon;
grant execute on function public.transition_academic_document_submission(uuid, text, text, integer)
  to authenticated;


-- === migration 20261023091500 ===
-- E4 follow-up: prevent RLS recursion when student SELECT policies call
-- academic_document_requirement_matches_student (FORCE RLS + SECURITY DEFINER).

create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return exists (
    select 1
    from public.academic_document_requirements r
    join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (r.campus_id is null or r.campus_id = sec.campus_id)
      and (r.programme_id is null or r.programme_id = e.programme_id)
      and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
      and (r.batch_id is null or r.batch_id = e.batch_id)
      and (r.semester_id is null or r.semester_id = e.semester_id)
      and (r.section_id is null or r.section_id = e.section_id)
  );
end;
$$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

-- Same hardening for coordinator review helper (reads enrolments/sections under FORCE RLS).
create or replace function public.academic_compliance_coordinator_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return
    public.is_faculty_coordinator()
    and exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = p_student_profile_id
        and e.institution_id = public.current_app_user_institution_id()
        and e.status = 'ACTIVE'
        and public.coordinator_has_scope(
          e.programme_id,
          e.batch_id,
          e.semester_id,
          e.section_id
        )
        and public.academic_enrolment_section_campus_visible(e.section_id)
    );
end;
$$;

revoke all on function public.academic_compliance_coordinator_can_review_student(uuid)
  from public, anon;
grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;
grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;


-- === migration 20261023093000 ===
-- E4: restore EXECUTE grants on compliance helpers for authenticated clients.

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

notify pgrst, 'reload schema';


-- Re-apply operational scope guard for academic_document_submissions (from 20261116220000 pattern)
do $$
declare
  tbl text := 'academic_document_submissions';
begin
  if to_regclass('public.' || tbl) is null then
    raise exception 'DOCUMENT_COMPLIANCE_FAIL: submissions table missing';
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


do $$
declare
  v_cnt integer;
begin
  if to_regclass('public.academic_document_requirements') is null
     or to_regclass('public.academic_document_submissions') is null
     or to_regclass('public.academic_document_review_events') is null then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: core tables missing';
  end if;

  if to_regprocedure('public.academic_documents_storage_can_access(text)') is null then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: storage access helper missing';
  end if;

  select count(*) into v_cnt
  from pg_policies
  where schemaname = 'public' and tablename = 'academic_document_submissions';
  if v_cnt <= 0 then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: submissions policies missing';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_document_submissions'
      and policyname = 'academic_document_submissions_scope_guard'
  ) then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: submissions scope_guard policy missing';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'academic_documents_storage%'
  ) then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: academic-documents storage policies missing';
  end if;

  raise notice 'DOCUMENT_COMPLIANCE_ASSERTIONS_OK (developer=NIKHILESH)';
end $$;

-- =============================================================================
-- POST-INSTALLATION ASSERTIONS (mandatory before COMMIT)
-- =============================================================================
do $$
declare
  v_memberships bigint;
  v_assignments_total bigint;
  v_assignments_active bigint;
  v_enrolments bigint;
  v_assessments bigint;
  v_attendance_sessions bigint;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_mig_checksum text;
  v_admissions_present integer;
  v_select_ok boolean;
  v_legacy_gone boolean;
  v_fn_ok boolean;
begin
  select count(*) into v_memberships from public.data_scope_memberships;
  select count(*) into v_assignments_total from public.faculty_assignments;
  select count(*) into v_assignments_active from public.faculty_assignments where status = 'ACTIVE';
  select count(*) into v_enrolments from public.student_academic_enrolments where status = 'ACTIVE';
  select count(*) into v_assessments from public.academic_assessments;
  select count(*) into v_attendance_sessions from public.academic_attendance_sessions;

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
  )
    and status = 'ACTIVE';

  select md5(string_agg(version || ':' || coalesce(name, ''), ',' order by version))
    into v_mig_checksum
  from supabase_migrations.schema_migrations;

  select count(*) into v_admissions_present
  from supabase_migrations.schema_migrations
  where version in ('20261211115628','20261211134359','20261211140257');

  v_fn_ok := to_regprocedure(
    'public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)'
  ) is not null;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_select'
      and cmd = 'SELECT'
      and permissive = 'RESTRICTIVE'
  ) into v_select_ok;

  select not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
  ) into v_legacy_gone;

  raise notice 'POST_INSTALL memberships=% assignments_total=% assignments_active=% enrolments=%',
    v_memberships, v_assignments_total, v_assignments_active, v_enrolments;
  raise notice 'POST_INSTALL assessments=% attendance_sessions=% targets_m=% dual_a=%',
    v_assessments, v_attendance_sessions, v_target_memberships, v_dual_assigns;

  if v_memberships <> 3213 then
    raise exception 'POST_INSTALL_FAIL: expected 3213 memberships, got %', v_memberships;
  end if;
  if v_assignments_total <> 35 then
    raise exception 'POST_INSTALL_FAIL: expected 35 faculty_assignments, got %', v_assignments_total;
  end if;
  if v_assignments_active <> 33 then
    raise exception 'POST_INSTALL_FAIL: expected 33 ACTIVE faculty_assignments, got %', v_assignments_active;
  end if;
  if v_enrolments <> 3007 then
    raise exception 'POST_INSTALL_FAIL: expected 3007 ACTIVE enrolments, got %', v_enrolments;
  end if;
  if v_assessments <> 1 then
    raise exception 'POST_INSTALL_FAIL: expected 1 assessment, got %', v_assessments;
  end if;
  if v_attendance_sessions <> 5 then
    raise exception 'POST_INSTALL_FAIL: expected 5 attendance sessions, got %', v_attendance_sessions;
  end if;
  if v_target_memberships <> 5 then
    raise exception 'POST_INSTALL_FAIL: expected exactly 5 target memberships, got %', v_target_memberships;
  end if;
  if v_dual_assigns <> 2 then
    raise exception 'POST_INSTALL_FAIL: expected exactly 2 ACTIVE dual faculty assignments, got %', v_dual_assigns;
  end if;
  if not (v_fn_ok and v_select_ok and v_legacy_gone) then
    raise exception 'POST_INSTALL_FAIL: Student own-enrolment RLS correction incomplete';
  end if;
  if to_regclass('public.academic_document_requirements') is null
     or to_regclass('public.academic_document_submissions') is null
     or to_regclass('public.academic_document_review_events') is null then
    raise exception 'POST_INSTALL_FAIL: Document Compliance tables missing';
  end if;
  if to_regprocedure('public.academic_compliance_can_review_student(uuid)') is null then
    raise exception 'POST_INSTALL_FAIL: academic_compliance_can_review_student missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_document_submissions'
      and policyname = 'academic_document_submissions_scope_guard'
  ) then
    raise exception 'POST_INSTALL_FAIL: academic_document_submissions_scope_guard missing';
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'POST_INSTALL_FAIL: migration ledger checksum mutated (%) - registration not authorized',
      v_mig_checksum;
  end if;
  if v_admissions_present <> 3 then
    raise exception 'POST_INSTALL_FAIL: Admissions migrations missing after install (%/3)', v_admissions_present;
  end if;
  if to_regprocedure(
    'public.save_timetable_slot_with_faculty_assignment(uuid,uuid,uuid,smallint,date,time without time zone,time without time zone,date,date,boolean,text)'
  ) is not null then
    raise exception 'POST_INSTALL_FAIL: Atomic Timetable RPC must not be installed';
  end if;

  raise notice 'POST_INSTALL_OK all_assertions_passed (developer=NIKHILESH)';
end $$;

commit;

select
  'PERMANENT_QA_INSTALLATION_PASS' as result,
  'NIKHILESH' as developer,
  'wfjfqrhrvfxhtehipnwv' as qa_project,
  3213::bigint as memberships,
  35::bigint as faculty_assignments_total,
  33::bigint as faculty_assignments_active,
  3007::bigint as enrolments_active,
  1::bigint as assessments,
  5::bigint as attendance_sessions,
  '3e0b019748a62932aa39e04f1384f67f' as migration_ledger_checksum_preserved,
  now() as verified_at;

