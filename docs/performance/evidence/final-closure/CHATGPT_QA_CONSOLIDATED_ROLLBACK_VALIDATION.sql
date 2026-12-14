-- =============================================================================
-- ISSM-OS â€” FINAL QA CLOSURE CONSOLIDATED VALIDATION SQL (ROLLBACK-ONLY)
-- Developer: NIKHILESH
-- QA project: wfjfqrhrvfxhtehipnwv
-- Production: ulfpefapjpglqrqbmgxp â€” STRICTLY PROHIBITED
-- Generated: 2026-12-11T12:05:04.729Z
--
-- EXECUTE AS: postgres (ChatGPT working Supabase SQL connection)
-- CONTRACT: Part A0 pre-exec ledger verify (no GUC handoff) + BEGIN … ROLLBACK
--           + Part E independent live baseline verify + explicit PASS result row
--           Zero permanent mutations. Do not rely on session GUCs after ROLLBACK.
-- Contains: baseline verify + 8 security function temp replace
--           + non-recursive Student own-enrolment scope_guard correction
--             (exact copy of QA-passed STUDENT_RLS_ROLLBACK_ONLY_TEST.sql)
--           + 5 memberships + 2 faculty assignments
--           + positive/negative authorization assertions (incl. ALU/MUST Students)
-- =============================================================================

-- =============================================================================
-- PART A0 — PRE-EXECUTION MIGRATION LEDGER VERIFY (outside rollback tx)
-- Independently recomputes live checksum. Does NOT store session GUCs for
-- post-ROLLBACK comparison (Supabase SQL Editor / ROLLBACK cannot be relied
-- on to preserve custom GUCs across the validation transaction).
-- Expected checksum: 3e0b019748a62932aa39e04f1384f67f
-- Preserve: 20261211115628, 20261211134359, 20261211140257
-- =============================================================================
do $$
declare
  v_mig_checksum text;
  v_admissions_present integer;
  v_admissions_missing text;
begin
  select md5(string_agg(version || ':' || coalesce(name, ''), ',' order by version))
    into v_mig_checksum
  from supabase_migrations.schema_migrations;

  select count(*) into v_admissions_present
  from supabase_migrations.schema_migrations
  where version in (
    '20261211115628',
    '20261211134359',
    '20261211140257'
  );

  select string_agg(v.version, ',' order by v.version)
    into v_admissions_missing
  from (
    values
      ('20261211115628'),
      ('20261211134359'),
      ('20261211140257')
  ) as v(version)
  where not exists (
    select 1
    from supabase_migrations.schema_migrations sm
    where sm.version = v.version
  );

  raise notice 'PRE_EXEC migration_ledger_checksum=%', v_mig_checksum;
  raise notice 'PRE_EXEC admissions_migrations_present=%/3 missing=%',
    v_admissions_present, coalesce(v_admissions_missing, '<none>');

  if v_admissions_present <> 3 then
    raise exception 'BASELINE_FAIL: Admissions migrations missing (%) - required 20261211115628,20261211134359,20261211140257',
      coalesce(v_admissions_missing, 'unknown');
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'BASELINE_FAIL: unexpected migration ledger checksum % (expected 3e0b019748a62932aa39e04f1384f67f after Admissions installs)',
      v_mig_checksum;
  end if;

  raise notice 'PRE_EXEC_OK ledger_and_admissions_verified (developer=NIKHILESH)';
end $$;

begin;

-- =============================================================================
-- PART A â€” BASELINE CAPTURE (corrected)
-- Expected: memberships>=3208, TOTAL assignments=33, ACTIVE=31, enrolments ACTIVE=3007
-- Checksums (both methods accepted as known baselines):
--   by_proname: 01e690051d46f55038fb8cc69cddfd2f
--   by_signature: ecd26638523185a179f68cc5e4b01497
-- Migration ledger: supabase_migrations.schema_migrations
--   expected checksum (dynamic capture baseline): 3e0b019748a62932aa39e04f1384f67f
--   Preserve Admissions migrations installed 2026-12-11:
--     20261211115628
--     20261211134359
--     20261211140257
-- =============================================================================
do $$
declare
  v_memberships bigint;
  v_assignments_total bigint;
  v_assignments_active bigint;
  v_enrolments bigint;
  v_fn_checksum_by_name text;
  v_fn_checksum_by_sig text;
  v_mig_checksum text;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_atomic_exists boolean;
  v_admissions_present integer;
  v_rec record;
begin
  select count(*) into v_memberships from public.data_scope_memberships;
  select count(*) into v_assignments_total from public.faculty_assignments;
  select count(*) into v_assignments_active from public.faculty_assignments where status = 'ACTIVE';
  select count(*) into v_enrolments from public.student_academic_enrolments where status = 'ACTIVE';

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

  -- Independently recompute live ledger inside tx (no session-GUC dependency)
  select md5(string_agg(version || ':' || coalesce(name, ''), ',' order by version))
    into v_mig_checksum
  from supabase_migrations.schema_migrations;

  select count(*) into v_admissions_present
  from supabase_migrations.schema_migrations
  where version in (
    '20261211115628',
    '20261211134359',
    '20261211140257'
  );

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

  v_atomic_exists := to_regprocedure(
    'public.save_timetable_slot_with_faculty_assignment(uuid,uuid,uuid,smallint,date,time without time zone,time without time zone,date,date,boolean,text)'
  ) is not null;

  raise notice 'BASELINE memberships=% assignments_total=% assignments_active=% enrolments_active=%',
    v_memberships, v_assignments_total, v_assignments_active, v_enrolments;
  raise notice 'BASELINE fn_checksum_by_proname=%', v_fn_checksum_by_name;
  raise notice 'BASELINE fn_checksum_by_signature=%', v_fn_checksum_by_sig;
  raise notice 'BASELINE migration_ledger_checksum=%', v_mig_checksum;
  raise notice 'BASELINE admissions_migrations_present=%/3', v_admissions_present;
  raise notice 'BASELINE target_benchmark_memberships=% dual_faculty_rows=% atomic_rpc=%',
    v_target_memberships, v_dual_assigns, v_atomic_exists;
  raise notice 'BASELINE document_requirements=% submissions=%',
    (to_regclass('public.academic_document_requirements') is not null),
    (to_regclass('public.academic_document_submissions') is not null);

  -- Capture exact live definitions + ACLs for operator permanent-rollback packaging
  for v_rec in
    select
      p.proname,
      p.oid::regprocedure::text as signature,
      md5(pg_get_functiondef(p.oid)) as def_md5,
      p.proowner::regrole::text as owner,
      coalesce(array_to_string(p.proacl, ', '), '<DEFAULT>') as acl,
      pg_get_functiondef(p.oid) as def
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
    raise notice 'LIVE_FN_SNAPSHOT name=% signature=% md5=% owner=% acl=%',
      v_rec.proname, v_rec.signature, v_rec.def_md5, v_rec.owner, v_rec.acl;
  end loop;

  if v_memberships < 3208 then
    raise exception 'BASELINE_FAIL: expected >=3208 memberships, got %', v_memberships;
  end if;
  if v_assignments_total <> 33 then
    raise exception 'BASELINE_FAIL: expected exactly 33 TOTAL faculty_assignments, got %', v_assignments_total;
  end if;
  if v_assignments_active <> 31 then
    raise exception 'BASELINE_FAIL: expected exactly 31 ACTIVE faculty_assignments, got %', v_assignments_active;
  end if;
  if v_enrolments <> 3007 then
    raise exception 'BASELINE_FAIL: expected exactly 3007 ACTIVE enrolments, got %', v_enrolments;
  end if;
  if v_fn_checksum_by_name is distinct from '01e690051d46f55038fb8cc69cddfd2f'
     and v_fn_checksum_by_sig is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_name is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_sig is distinct from '01e690051d46f55038fb8cc69cddfd2f' then
    raise exception 'BASELINE_FAIL: unexpected security function checksums name=% sig=%',
      v_fn_checksum_by_name, v_fn_checksum_by_sig;
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'BASELINE_FAIL: unexpected migration ledger checksum % (expected 3e0b019748a62932aa39e04f1384f67f after Admissions installs)',
      v_mig_checksum;
  end if;
  if v_admissions_present <> 3 then
    raise exception 'BASELINE_FAIL: Admissions migrations not all present (%/%)',
      v_admissions_present, 3;
  end if;
  if v_target_memberships <> 0 then
    raise exception 'BASELINE_ABORT: target benchmark memberships already present (%)', v_target_memberships;
  end if;
  if v_dual_assigns <> 0 then
    raise exception 'BASELINE_ABORT: deterministic dual-faculty assignment IDs already present';
  end if;
  if v_atomic_exists then
    raise exception 'BASELINE_FAIL: atomic timetable RPC already installed; essential freeze violated';
  end if;

  perform set_config('issm.baseline_memberships', v_memberships::text, true);
  perform set_config('issm.baseline_assignments_total', v_assignments_total::text, true);
  perform set_config('issm.baseline_assignments_active', v_assignments_active::text, true);
  perform set_config('issm.baseline_enrolments', v_enrolments::text, true);
  perform set_config('issm.baseline_fn_checksum_name', coalesce(v_fn_checksum_by_name, ''), true);
  perform set_config('issm.baseline_fn_checksum_sig', coalesce(v_fn_checksum_by_sig, ''), true);
end $$;



-- =============================================================================
-- PART B â€” TEMPORARY SECURITY FUNCTION REPLACEMENT (rolled back at end)
-- Source: ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql (COMMIT stripped)
-- =============================================================================

-- =============================================================================
-- ISSM-OS â€” ACADEMICS P0 SECURITY FUNCTIONS (FORWARD SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp â€” STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE FORWARD PROPOSAL â€” NOT EXECUTED BY THIS AGENT.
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
-- PART B2 â€” TEMPORARY INTERNAL-FUNCTION PROBES (ACL-preserving; rolled back)
-- Do NOT permanently grant execute on internal helpers.
-- =============================================================================
create or replace function public.__issm_qa_probe_notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (user_id uuid, to_email text, kind text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select * from public.notification_assignment_recipients(p_faculty_assignment_id);
$$;
revoke all on function public.__issm_qa_probe_notification_assignment_recipients(uuid) from public, anon;
grant execute on function public.__issm_qa_probe_notification_assignment_recipients(uuid) to authenticated;

create or replace function public.__issm_qa_probe_assessment_mutate_auth(
  p_programme_id uuid, p_batch_id uuid, p_semester_id uuid, p_section_id uuid,
  p_subject_id uuid, p_on_date date, p_allow_faculty boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'PROBE_NO_AUTH' using errcode = 'P0001';
  end if;
  perform public.academic_assessment_require_mutate_auth(
    p_programme_id, p_batch_id, p_semester_id, p_section_id, p_subject_id, p_on_date, p_allow_faculty
  );
end;
$$;
revoke all on function public.__issm_qa_probe_assessment_mutate_auth(uuid,uuid,uuid,uuid,uuid,date,boolean)
  from public, anon;
grant execute on function public.__issm_qa_probe_assessment_mutate_auth(uuid,uuid,uuid,uuid,uuid,date,boolean)
  to authenticated;

create or replace function public.__issm_qa_probe_marks_lock(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.academic_assessments;
begin
  if auth.uid() is null then
    raise exception 'PROBE_NO_AUTH' using errcode = 'P0001';
  end if;
  v_row := public.academic_marks_lock_completed_assessment(p_assessment_id);
  return v_row.id;
end;
$$;
revoke all on function public.__issm_qa_probe_marks_lock(uuid) from public, anon;
grant execute on function public.__issm_qa_probe_marks_lock(uuid) to authenticated;

create or replace function public.__issm_qa_probe_documents_coordinator(p_owner_type text, p_owner_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.academic_documents_coordinator_can_access_owner(p_owner_type, p_owner_profile_id), false);
$$;
revoke all on function public.__issm_qa_probe_documents_coordinator(text, uuid) from public, anon;
grant execute on function public.__issm_qa_probe_documents_coordinator(text, uuid) to authenticated;

-- =============================================================================
-- PART B3 — TEMPORARY STUDENT OWN-ENROLMENT SCOPE GUARD (rolled back)
-- Exact non-recursive implementation from STUDENT_RLS_ROLLBACK_ONLY_TEST.sql
-- (QA PASS 2026-12-12). Source: STUDENT_OWN_ENROLMENT_SCOPE_GUARD_FORWARD.sql
-- =============================================================================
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
begin
  if to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is null then
    raise exception 'TEMP_POLICY_FAIL: student_can_select_own_enrolment helper missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_select'
      and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'TEMP_POLICY_FAIL: student_academic_enrolments_scope_guard_select missing';
  end if;
  raise notice 'TEMP_POLICY_OK non-recursive student own-enrolment scope_guard installed (rolled back at end)';
end $$;

-- =============================================================================
-- PART C — TEMPORARY FIXTURES + POSITIVE/NEGATIVE AUTHORIZATION ASSERTIONS
-- =============================================================================
do $$
declare
  v_inst uuid := '6131c818-b55b-4ca1-9c48-0d885c32bc8d';
  v_scope uuid := 'd07dacda-7652-44d6-bcb8-7f02320db5dc';
  v_alu_campus uuid := '326ac811-c9f5-40fd-a2f0-77fda284afa6';
  v_must_campus uuid := 'bda1a3ba-4d6c-4806-8178-7a74a4da1c50';
  v_alu_admin uuid := '05075f02-b8f7-4775-81fb-e0adf9ae2177';
  v_must_admin uuid := '67a379d7-47c5-46ad-9e48-a64ae7ed2038';
  v_dual_admin uuid := 'd9869427-a3be-4bd9-8d75-e02e11ce2c3a';
  v_dual_coord uuid := '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2';
  v_dual_fac_user uuid := '890d911f-712f-466b-a53e-96bfc64ef1c1';
  v_dual_fac_profile uuid := 'ddcfc5a0-7f50-4296-9d69-e25436f82d8a';
  v_alu_assign_id uuid := '20261211-0001-4000-8000-000000000001';
  v_must_assign_id uuid := '20261211-0002-4000-8000-000000000002';
  v_alu_sec uuid := 'd68030f0-21ad-4cb5-a60e-a0c39b246883';
  v_must_sec uuid := '65ecda6e-2a53-436b-8920-c8b9bc9b10e2';
  -- ChatGPT-verified ACTIVE TEST student fixtures (Auth + enrolment in benchmark scope)
  v_alu_student_user uuid := 'e15d0058-28b6-407c-8218-fa13f79515dc';
  v_alu_student_profile uuid := '21bdba39-96ae-41e7-8dbe-cf33fee00ba7';
  v_alu_enrolment_id uuid := 'bca3f160-e136-4742-934c-22e6d0130ee8';
  v_must_student_user uuid := '54ac19b3-869c-4346-8ba1-c0e898ddfa03';
  v_must_student_profile uuid := 'e0228c5e-c03c-4c66-aad2-6d300c5e0e56';
  v_must_enrolment_id uuid := '16e2b91d-bab4-4e9a-804e-f6e6e185f13b';

  v_sample_alu_assignment_id uuid;
  v_sample_must_assignment_id uuid;
  v_sample_other_test_assignment_id uuid;
  v_sample_real_scope_id uuid;
  v_sample_session_id uuid;
  v_sample_must_session_id uuid;
  v_sample_draft_session_id uuid;
  v_sample_assessment_id uuid;
  v_sample_must_assessment_id uuid;
  v_sample_completed_assessment_id uuid;
  v_alu_prog uuid; v_alu_batch uuid; v_alu_sem uuid; v_alu_sec_id uuid; v_alu_subj uuid;
  v_must_prog uuid; v_must_batch uuid; v_must_sem uuid; v_must_sec_id uuid; v_must_subj uuid;
  v_alu_student_prog uuid;
  v_alu_student_batch uuid;
  v_alu_student_sem uuid;
  v_alu_student_sec uuid;
  v_must_student_prog uuid;
  v_must_student_batch uuid;
  v_must_student_sem uuid;
  v_must_student_sec uuid;
  v_alu_student_campus uuid;
  v_must_student_campus uuid;
  v_coord_expected integer;
  v_faculty_students_expected integer;
  v_recipient_students integer;
  v_recipient_faculty integer;
  v_recipient_foreign integer;
  v_cnt integer;
  v_cnt2 integer;
  v_denied boolean;
  v_uca_id uuid;
  v_alu_enr_status text;
  v_alu_enr_reason text;
  v_alu_enr_updated timestamptz;
  v_must_enr_status text;
  v_must_enr_reason text;
  v_must_enr_updated timestamptz;
begin
  if not exists (
    select 1 from public.data_scopes where id = v_scope and institution_id = v_inst and kind = 'TEST'
  ) then
    raise exception 'PREFLIGHT_FAIL: benchmark TEST scope missing';
  end if;

  select count(*) into v_cnt
  from public.users
  where id in (v_alu_admin, v_must_admin, v_dual_admin, v_dual_coord, v_dual_fac_user)
    and institution_id = v_inst and status = 'ACTIVE' and data_class = 'TEST';
  if v_cnt <> 5 then
    raise exception 'PREFLIGHT_FAIL: expected 5 ACTIVE TEST users, found %', v_cnt;
  end if;

  if not exists (
    select 1 from public.faculty_profiles
    where id = v_dual_fac_profile and user_id = v_dual_fac_user
      and institution_id = v_inst and status = 'ACTIVE'
  ) then
    raise exception 'PREFLIGHT_FAIL: dual faculty profile ineligible';
  end if;

  -- Capture/verify student fixtures as postgres (no RLS) BEFORE role switch / JWT claims.
  -- Do NOT rediscover students under authenticated role (authorization-context trap).
  select
    e.programme_id, e.batch_id, e.semester_id, e.section_id, s.campus_id
    into v_alu_student_prog, v_alu_student_batch, v_alu_student_sem, v_alu_student_sec, v_alu_student_campus
  from public.student_academic_enrolments e
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  join public.sections s on s.id = e.section_id
  where e.id = v_alu_enrolment_id
    and e.student_profile_id = v_alu_student_profile
    and sp.user_id = v_alu_student_user
    and e.institution_id = v_inst
    and sp.institution_id = v_inst
    and u.institution_id = v_inst
    and e.scope_id = v_scope
    and e.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and coalesce(u.data_class, 'UNKNOWN') = 'TEST'
    and s.campus_id = v_alu_campus;

  if not found then
    raise exception 'PREFLIGHT_FAIL: ALU student fixture missing/ineligible (user=% profile=% enrolment=%)',
      v_alu_student_user, v_alu_student_profile, v_alu_enrolment_id;
  end if;

  select
    e.programme_id, e.batch_id, e.semester_id, e.section_id, s.campus_id
    into v_must_student_prog, v_must_student_batch, v_must_student_sem, v_must_student_sec, v_must_student_campus
  from public.student_academic_enrolments e
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  join public.sections s on s.id = e.section_id
  where e.id = v_must_enrolment_id
    and e.student_profile_id = v_must_student_profile
    and sp.user_id = v_must_student_user
    and e.institution_id = v_inst
    and sp.institution_id = v_inst
    and u.institution_id = v_inst
    and e.scope_id = v_scope
    and e.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and coalesce(u.data_class, 'UNKNOWN') = 'TEST'
    and s.campus_id = v_must_campus;

  if not found then
    raise exception 'PREFLIGHT_FAIL: MUST student fixture missing/ineligible (user=% profile=% enrolment=%)',
      v_must_student_user, v_must_student_profile, v_must_enrolment_id;
  end if;

  select e.status, e.change_reason, e.updated_at
    into v_alu_enr_status, v_alu_enr_reason, v_alu_enr_updated
  from public.student_academic_enrolments e
  where e.id = v_alu_enrolment_id;

  select e.status, e.change_reason, e.updated_at
    into v_must_enr_status, v_must_enr_reason, v_must_enr_updated
  from public.student_academic_enrolments e
  where e.id = v_must_enrolment_id;

  raise notice 'FIXTURE_OK ALU_STUDENT user=% profile=% enrolment=% campus=%',
    v_alu_student_user, v_alu_student_profile, v_alu_enrolment_id, v_alu_student_campus;
  raise notice 'FIXTURE_OK MUST_STUDENT user=% profile=% enrolment=% campus=%',
    v_must_student_user, v_must_student_profile, v_must_enrolment_id, v_must_student_campus;

  -- Capture fixtures as postgres (no RLS) BEFORE role switch
  select a.id into v_sample_alu_assignment_id
  from public.faculty_assignments a
  join public.sections s on s.id = a.section_id
  where a.scope_id = v_scope and a.status = 'ACTIVE' and s.campus_id = v_alu_campus
  order by a.id limit 1;

  select a.id into v_sample_must_assignment_id
  from public.faculty_assignments a
  join public.sections s on s.id = a.section_id
  where a.scope_id = v_scope and a.status = 'ACTIVE' and s.campus_id = v_must_campus
  order by a.id limit 1;

  select a.id into v_sample_other_test_assignment_id
  from public.faculty_assignments a
  join public.data_scopes ds on ds.id = a.scope_id
  where ds.kind = 'TEST' and a.scope_id <> v_scope and a.status = 'ACTIVE'
  order by a.id limit 1;

  select ds.id into v_sample_real_scope_id
  from public.data_scopes ds where ds.institution_id = v_inst and ds.kind = 'REAL' limit 1;

  select s.id into v_sample_session_id
  from public.academic_attendance_sessions s
  join public.sections sec on sec.id = s.section_id
  where s.scope_id = v_scope and sec.campus_id = v_alu_campus
  order by s.id limit 1;

  select s.id into v_sample_must_session_id
  from public.academic_attendance_sessions s
  join public.sections sec on sec.id = s.section_id
  where s.scope_id = v_scope and sec.campus_id = v_must_campus
  order by s.id limit 1;

  select s.id into v_sample_draft_session_id
  from public.academic_attendance_sessions s
  join public.sections sec on sec.id = s.section_id
  where s.scope_id = v_scope and s.status = 'DRAFT' and sec.campus_id = v_alu_campus
  order by s.id limit 1;

  select a.id, a.programme_id, a.batch_id, a.semester_id, a.section_id, a.subject_id
    into v_sample_assessment_id, v_alu_prog, v_alu_batch, v_alu_sem, v_alu_sec_id, v_alu_subj
  from public.academic_assessments a
  join public.sections sec on sec.id = a.section_id
  where a.scope_id = v_scope and sec.campus_id = v_alu_campus
  order by a.id limit 1;

  select a.id, a.programme_id, a.batch_id, a.semester_id, a.section_id, a.subject_id
    into v_sample_must_assessment_id, v_must_prog, v_must_batch, v_must_sem, v_must_sec_id, v_must_subj
  from public.academic_assessments a
  join public.sections sec on sec.id = a.section_id
  where a.scope_id = v_scope and sec.campus_id = v_must_campus
  order by a.id limit 1;

  select a.id into v_sample_completed_assessment_id
  from public.academic_assessments a
  join public.sections sec on sec.id = a.section_id
  where a.scope_id = v_scope and a.status = 'COMPLETED' and sec.campus_id = v_alu_campus
  order by a.id limit 1;

  if v_sample_alu_assignment_id is null or v_sample_must_assignment_id is null then
    raise exception 'PREFLIGHT_FAIL: missing ALU/MUST sample assignments in benchmark scope';
  end if;

  -- Create missing attendance/assessment fixtures inside this transaction (rolled back)
  if v_sample_session_id is null then
    insert into public.academic_attendance_sessions (
      institution_id, programme_id, batch_id, semester_id, section_id, subject_id,
      attendance_date, mode, daily_slot, status, scope_id, created_by
    ) values (
      v_inst,
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      v_alu_sec,
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      current_date,
      'TWICE_DAILY',
      'MORNING',
      'DRAFT',
      v_scope,
      v_dual_admin
    )
    returning id into v_sample_session_id;
    v_sample_draft_session_id := v_sample_session_id;
    raise notice 'FIXTURE_CREATED temporary ALU attendance session %', v_sample_session_id;
  end if;

  if v_sample_must_session_id is null then
    insert into public.academic_attendance_sessions (
      institution_id, programme_id, batch_id, semester_id, section_id, subject_id,
      attendance_date, mode, daily_slot, status, scope_id, created_by
    ) values (
      v_inst,
      'fe689209-ac38-4e5c-9382-c22b32979b27',
      'c8bbcf7f-c49a-4f72-9084-0f39294ded91',
      '87d487d7-1b61-4ea3-85d1-a790c051e9c3',
      v_must_sec,
      'd8f18802-43ac-44eb-abf6-274dcdf3049b',
      current_date,
      'TWICE_DAILY',
      'MORNING',
      'DRAFT',
      v_scope,
      v_dual_admin
    )
    returning id into v_sample_must_session_id;
    raise notice 'FIXTURE_CREATED temporary MUST attendance session %', v_sample_must_session_id;
  end if;

  if v_sample_assessment_id is null then
    insert into public.academic_assessments (
      institution_id, programme_id, batch_id, semester_id, section_id, subject_id,
      title, assessment_type, status, maximum_marks, starts_at, ends_at, scope_id, created_by
    ) values (
      v_inst,
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      v_alu_sec,
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      'QA rollback-only ALU assessment',
      'INTERNAL_TEST',
      'DRAFT',
      100,
      now(),
      now() + interval '1 hour',
      v_scope,
      v_dual_admin
    )
    returning id, programme_id, batch_id, semester_id, section_id, subject_id
    into v_sample_assessment_id, v_alu_prog, v_alu_batch, v_alu_sem, v_alu_sec_id, v_alu_subj;
    raise notice 'FIXTURE_CREATED temporary ALU assessment %', v_sample_assessment_id;
  end if;

  if v_sample_must_assessment_id is null then
    insert into public.academic_assessments (
      institution_id, programme_id, batch_id, semester_id, section_id, subject_id,
      title, assessment_type, status, maximum_marks, starts_at, ends_at, scope_id, created_by
    ) values (
      v_inst,
      'fe689209-ac38-4e5c-9382-c22b32979b27',
      'c8bbcf7f-c49a-4f72-9084-0f39294ded91',
      '87d487d7-1b61-4ea3-85d1-a790c051e9c3',
      v_must_sec,
      'd8f18802-43ac-44eb-abf6-274dcdf3049b',
      'QA rollback-only MUST assessment',
      'INTERNAL_TEST',
      'DRAFT',
      100,
      now(),
      now() + interval '1 hour',
      v_scope,
      v_dual_admin
    )
    returning id, programme_id, batch_id, semester_id, section_id, subject_id
    into v_sample_must_assessment_id, v_must_prog, v_must_batch, v_must_sem, v_must_sec_id, v_must_subj;
    raise notice 'FIXTURE_CREATED temporary MUST assessment %', v_sample_must_assessment_id;
  end if;

  if v_sample_assessment_id is null or v_sample_must_assessment_id is null
     or v_sample_session_id is null or v_sample_must_session_id is null then
    raise exception 'PREFLIGHT_FAIL: required attendance/assessment fixtures could not be established';
  end if;

  -- Exact expected coordinator + faculty student counts (captured as postgres)
  select count(*) into v_coord_expected
  from public.student_academic_enrolments e
  where e.status = 'ACTIVE'
    and e.scope_id = v_scope
    and public.coordinator_has_scope(e.programme_id, e.batch_id, e.semester_id, e.section_id);
  -- coordinator_has_scope uses auth.uid(); capture via dual_coord JWT after role switch instead.
  v_coord_expected := null;

  select count(*) into v_faculty_students_expected
  from public.student_academic_enrolments e
  where e.status = 'ACTIVE'
    and e.scope_id = v_scope
    and e.section_id in (v_alu_sec, v_must_sec);
  if v_faculty_students_expected <= 0 then
    raise exception 'PREFLIGHT_FAIL: expected students in dual-faculty sections';
  end if;

  insert into public.data_scope_memberships (scope_id, user_id)
  values
    (v_scope, v_alu_admin),
    (v_scope, v_must_admin),
    (v_scope, v_dual_admin),
    (v_scope, v_dual_coord),
    (v_scope, v_dual_fac_user);

  insert into public.faculty_assignments (
    id, institution_id, faculty_profile_id,
    programme_id, batch_id, semester_id, section_id, subject_id,
    status, effective_from, effective_to, scope_id, change_reason, created_by
  ) values
    (
      v_alu_assign_id, v_inst, v_dual_fac_profile,
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      v_alu_sec,
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      'ACTIVE', current_date, null, v_scope,
      'QA rollback-only dual-faculty ALU assignment (developer=NIKHILESH)', null
    ),
    (
      v_must_assign_id, v_inst, v_dual_fac_profile,
      'fe689209-ac38-4e5c-9382-c22b32979b27',
      'c8bbcf7f-c49a-4f72-9084-0f39294ded91',
      '87d487d7-1b61-4ea3-85d1-a790c051e9c3',
      v_must_sec,
      'd8f18802-43ac-44eb-abf6-274dcdf3049b',
      'ACTIVE', current_date, null, v_scope,
      'QA rollback-only dual-faculty MUST assignment (developer=NIKHILESH)', null
    );

  execute 'set local role authenticated';

  -- ========== ALU ADMIN ==========
  perform set_config('request.jwt.claim.sub', v_alu_admin::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  if v_cnt <> 1799 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: enrolments ALU=% expected 1799', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: MUST enrolment leak=%', v_cnt;
  end if;

  -- ACTIVE assignments: baseline ALU active in scope was 18 (+1 temp dual) => 19 if all existing ALU were active
  select count(*) into v_cnt
  from public.faculty_assignments a
  join public.sections s on s.id = a.section_id
  where a.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  select count(*) into v_cnt2
  from public.faculty_assignments a
  join public.sections s on s.id = a.section_id
  where a.status = 'ACTIVE' and s.campus_id = v_must_campus;
  if v_cnt2 <> 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: MUST assignments leaked=%', v_cnt2;
  end if;
  if v_cnt < 1 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: expected ALU active assignments >0, got %', v_cnt;
  end if;

  if not coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN1]: own ALU assignment manage denied';
  end if;
  if coalesce(public.notification_caller_can_manage_assignments(array[v_sample_must_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN1]: cross-campus MUST manage wrongly allowed';
  end if;
  if v_sample_other_test_assignment_id is not null
     and coalesce(public.notification_caller_can_manage_assignments(array[v_sample_other_test_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN1]: unrelated TEST manage wrongly allowed';
  end if;

  -- FN2 via temporary probe (preserves internal ACL)
  select count(*) filter (where kind = 'STUDENT'),
         count(*) filter (where kind = 'FACULTY')
    into v_recipient_students, v_recipient_faculty
  from public.__issm_qa_probe_notification_assignment_recipients(v_sample_alu_assignment_id);
  if v_recipient_students <= 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN2]: expected >0 STUDENT recipients, got %', v_recipient_students;
  end if;
  if v_recipient_faculty <= 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN2]: expected >0 FACULTY recipients, got %', v_recipient_faculty;
  end if;

  select count(*) into v_recipient_foreign
  from public.__issm_qa_probe_notification_assignment_recipients(v_sample_alu_assignment_id) r
  join public.users u on u.id = r.user_id
  where coalesce(u.data_class, 'UNKNOWN') <> 'TEST';
  if v_recipient_foreign <> 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN2]: REAL/non-TEST recipients leaked=%', v_recipient_foreign;
  end if;

  select count(*) into v_cnt
  from public.__issm_qa_probe_notification_assignment_recipients(v_sample_must_assignment_id);
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN2]: MUST recipients visible cross-campus=%', v_cnt;
  end if;

  if not coalesce(public.academic_attendance_can_staff_access_session(v_sample_session_id), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN3]: own campus attendance session denied';
  end if;
  if coalesce(public.academic_attendance_can_staff_access_session(v_sample_must_session_id), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN3]: cross-campus attendance session wrongly allowed';
  end if;

  if v_sample_draft_session_id is not null then
    if not coalesce(public.academic_attendance_can_mark_draft_session(v_sample_draft_session_id), false) then
      raise exception 'ASSERT_FAIL[ALU_ADMIN][FN4]: draft mark denied for authorized session';
    end if;
  end if;

  -- FN5 positive (own campus hierarchy captured pre-role-switch)
  begin
    perform public.__issm_qa_probe_assessment_mutate_auth(
      v_alu_prog, v_alu_batch, v_alu_sem, v_alu_sec_id, v_alu_subj, current_date, true
    );
  exception when others then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN5]: own assessment mutate denied: %', sqlerrm;
  end;

  -- FN5 negative: MUST hierarchy must raise P0001; success is a hard fail
  v_denied := false;
  begin
    perform public.__issm_qa_probe_assessment_mutate_auth(
      v_must_prog, v_must_batch, v_must_sem, v_must_sec_id, v_must_subj, current_date, true
    );
    v_denied := false;
  exception
    when sqlstate 'P0001' then v_denied := true;
    when others then
      raise exception 'ASSERT_FAIL[ALU_ADMIN][FN5]: unexpected error on MUST mutate: %', sqlerrm;
  end;
  if not v_denied then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN5]: MUST assessment mutate wrongly allowed';
  end if;

  -- FN6 negative: MUST marks lock must raise
  v_denied := false;
  begin
    perform public.__issm_qa_probe_marks_lock(v_sample_must_assessment_id);
    v_denied := false;
  exception
    when sqlstate 'P0001' then v_denied := true;
    when others then
      raise exception 'ASSERT_FAIL[ALU_ADMIN][FN6]: unexpected error on MUST marks lock: %', sqlerrm;
  end;
  if not v_denied then
    raise exception 'ASSERT_FAIL[ALU_ADMIN][FN6]: MUST marks lock wrongly allowed';
  end if;

  if v_sample_real_scope_id is not null and coalesce(public.operational_scope_visible(v_sample_real_scope_id), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: REAL scope wrongly visible';
  end if;
  select count(*) into v_cnt from public.admission_leads;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[ALU_ADMIN]: Admissions leak=%', v_cnt; end if;
  select count(*) into v_cnt from public.hr_employees;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[ALU_ADMIN]: HR leak=%', v_cnt; end if;
  -- Explicit Placements isolation
  select count(*) into v_cnt from public.placement_companies;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[ALU_ADMIN]: Placements companies leak=%', v_cnt; end if;
  select count(*) into v_cnt from public.placement_student_identities;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[ALU_ADMIN]: Placements identities leak=%', v_cnt; end if;

  -- Campus revocation: temporarily close ALU campus access for ALU admin
  select uca.id into v_uca_id
  from public.user_campus_access uca
  where uca.user_id = v_alu_admin and uca.campus_id = v_alu_campus and uca.status = 'ACTIVE'
  limit 1;
  if v_uca_id is null then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: missing ACTIVE ALU campus access row for revocation test';
  end if;
  -- Need elevated role to mutate campus access
  execute 'reset role';
  update public.user_campus_access
    set status = 'INACTIVE', effective_to = now() - interval '1 second'
  where id = v_uca_id;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', v_alu_admin::text, true);
  if coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: campus revocation did not deny assignment manage';
  end if;
  execute 'reset role';
  update public.user_campus_access
    set status = 'ACTIVE', effective_to = null
  where id = v_uca_id;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', v_alu_admin::text, true);
  if not coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_ADMIN]: campus access restore failed to re-authorize';
  end if;

  -- ========== MUST ADMIN ==========
  perform set_config('request.jwt.claim.sub', v_must_admin::text, true);
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  select count(*) into v_cnt2
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  if v_cnt <> 1200 or v_cnt2 <> 0 then
    raise exception 'ASSERT_FAIL[MUST_ADMIN]: enrolments MUST=% ALU=% (exp 1200/0)', v_cnt, v_cnt2;
  end if;
  if coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[MUST_ADMIN][FN1]: ALU manage wrongly allowed';
  end if;
  select count(*) into v_cnt
  from public.__issm_qa_probe_notification_assignment_recipients(v_sample_alu_assignment_id);
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[MUST_ADMIN][FN2]: ALU recipients leaked=%', v_cnt;
  end if;
  select count(*) into v_cnt from public.placement_companies;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[MUST_ADMIN]: Placements leak=%', v_cnt; end if;

  -- ========== DUAL ADMIN ==========
  perform set_config('request.jwt.claim.sub', v_dual_admin::text, true);
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  select count(*) into v_cnt2
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  if v_cnt <> 1799 or v_cnt2 <> 1200 then
    raise exception 'ASSERT_FAIL[DUAL_ADMIN]: ALU=% MUST=% (exp 1799/1200)', v_cnt, v_cnt2;
  end if;
  if not coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id, v_sample_must_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[DUAL_ADMIN][FN1]: dual manage of ALU+MUST denied';
  end if;

  -- ========== DUAL COORDINATOR (exact scoped count) ==========
  perform set_config('request.jwt.claim.sub', v_dual_coord::text, true);
  select count(*) into v_coord_expected
  from public.student_academic_enrolments e
  where e.status = 'ACTIVE'
    and coalesce(public.coordinator_has_scope(e.programme_id, e.batch_id, e.semester_id, e.section_id), false);
  select count(*) into v_cnt
  from public.student_academic_enrolments e where e.status = 'ACTIVE';
  if v_coord_expected <= 0 then
    raise exception 'ASSERT_FAIL[DUAL_COORD]: expected authorized enrolments >0 via coordinator_has_scope';
  end if;
  if v_cnt <> v_coord_expected then
    raise exception 'ASSERT_FAIL[DUAL_COORD]: visible enrolments=% expected exact scoped %', v_cnt, v_coord_expected;
  end if;

  -- FN7: document owner access via probe — use postgres-captured MUST student (no post-JWT rediscovery)
  if coalesce(public.__issm_qa_probe_documents_coordinator('STUDENT', v_must_student_profile), false)
     and not coalesce(
       public.coordinator_has_scope(
         v_must_student_prog, v_must_student_batch, v_must_student_sem, v_must_student_sec
       ),
       false
     ) then
    raise exception 'ASSERT_FAIL[DUAL_COORD][FN7]: document owner access granted outside coordinator scope';
  end if;

  -- ========== DUAL FACULTY ==========
  perform set_config('request.jwt.claim.sub', v_dual_fac_user::text, true);
  select count(*) into v_cnt
  from public.faculty_assignments a
  where a.faculty_profile_id = v_dual_fac_profile
    and a.id in (v_alu_assign_id, v_must_assign_id)
    and a.status = 'ACTIVE';
  if v_cnt <> 2 then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY]: own assignments=% expected 2', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.faculty_assignments a where a.status = 'ACTIVE';
  if v_cnt <> 2 then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY]: visible active assignments=% expected exactly 2', v_cnt;
  end if;

  if not coalesce(
    public.faculty_has_subject_assignment_for_date(
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      v_alu_sec,
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      current_date
    ), false
  ) then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY][FN8]: ALU subject assignment for today denied';
  end if;

  if coalesce(
    public.faculty_has_subject_assignment_for_date(
      '52620ec7-6fbe-4470-9e02-cff8b3f7755a',
      '67f16721-0874-46f2-b6b7-4ac35c07e92b',
      '27efb250-f87e-4aa1-b69a-a26159f90d47',
      v_alu_sec,
      'fb9e581a-a135-4940-af75-0e4b7ce637b1',
      (current_date - 400)
    ), false
  ) then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY][FN8]: pre-effective date wrongly allowed';
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.status = 'ACTIVE' and e.section_id in (v_alu_sec, v_must_sec);
  if v_cnt <> v_faculty_students_expected then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY]: students=% expected exact %', v_cnt, v_faculty_students_expected;
  end if;

  if v_sample_real_scope_id is not null and coalesce(public.operational_scope_visible(v_sample_real_scope_id), false) then
    raise exception 'ASSERT_FAIL[DUAL_FACULTY]: REAL scope leaked';
  end if;
  select count(*) into v_cnt from public.placement_companies;
  if v_cnt <> 0 then raise exception 'ASSERT_FAIL[DUAL_FACULTY]: Placements leak=%', v_cnt; end if;

  -- ========== ALU STUDENT own-enrolment (QA-passed non-recursive policy) ==========
  perform set_config('request.jwt.claim.sub', v_alu_student_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  if coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: shared TEST scope wrongly visible via membership (Students must not require memberships)';
  end if;

  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.id = v_alu_enrolment_id;
  exception
    when sqlstate '42P17' then
      raise exception 'ASSERT_FAIL[ALU_STUDENT]: infinite recursion on own enrolment SELECT';
  end;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: own enrolment inaccessible (got % for %); authorization defect — do not weaken RLS',
      v_cnt, v_alu_enrolment_id;
  end if;

  select count(*) into v_cnt from public.student_academic_enrolments;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: expected exactly 1 visible enrolment (own only), got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_profiles sp
  where sp.id = v_alu_student_profile;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: own student_profile inaccessible (got % for %)',
      v_cnt, v_alu_student_profile;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_must_enrolment_id;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: opposite MUST enrolment leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_profiles sp
  where sp.id = v_must_student_profile;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: opposite MUST student_profile leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.data_scopes ds on ds.id = e.scope_id
  where ds.kind = 'TEST'
    and e.scope_id is distinct from v_scope;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: unrelated TEST enrolments leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  left join public.data_scopes ds on ds.id = e.scope_id
  where e.scope_id is null or ds.kind = 'REAL';
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: REAL enrolments leaked=%', v_cnt;
  end if;

  if v_sample_real_scope_id is not null
     and coalesce(public.operational_scope_visible(v_sample_real_scope_id), false) then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: REAL scope wrongly visible';
  end if;

  -- Unauthorized UPDATE: 42501 = expected denial; else require 0 rows.
  v_denied := false;
  v_cnt := null;
  begin
    update public.student_academic_enrolments
      set change_reason = coalesce(change_reason, '') || ''
    where id = v_alu_enrolment_id;
    get diagnostics v_cnt = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
      v_cnt := 0;
    when sqlstate '42501' then
      v_denied := true;
      v_cnt := 0;
  end;
  if coalesce(v_cnt, -1) <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: unauthorized UPDATE affected % rows', v_cnt;
  end if;

  -- Unauthorized DELETE: no DELETE grant → expect 42501 (or 0 rows).
  v_denied := false;
  v_cnt := null;
  begin
    delete from public.student_academic_enrolments where id = v_alu_enrolment_id;
    get diagnostics v_cnt = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
      v_cnt := 0;
    when sqlstate '42501' then
      v_denied := true;
      v_cnt := 0;
  end;
  if not v_denied and coalesce(v_cnt, -1) <> 0 then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: unauthorized DELETE affected % rows', v_cnt;
  end if;

  -- Unauthorized INSERT: expect 42501 only (do not swallow unexpected errors).
  v_denied := false;
  begin
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id,
      status, scope_id
    ) values (
      v_inst, v_alu_student_profile, v_alu_student_prog, v_alu_student_batch, v_alu_student_sem, v_alu_student_sec,
      'ACTIVE', v_scope
    );
  exception
    when insufficient_privilege then
      v_denied := true;
    when sqlstate '42501' then
      v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: unauthorized INSERT allowed';
  end if;

  if coalesce(public.notification_caller_can_manage_assignments(array[v_sample_alu_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: manage assignments wrongly allowed';
  end if;
  if coalesce(public.is_academic_admin(), false) then
    raise exception 'ASSERT_FAIL[ALU_STUDENT]: student elevated to academic admin';
  end if;

  -- ========== MUST STUDENT own-enrolment ==========
  perform set_config('request.jwt.claim.sub', v_must_student_user::text, true);

  if coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: shared TEST scope wrongly visible via membership (Students must not require memberships)';
  end if;

  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.id = v_must_enrolment_id;
  exception
    when sqlstate '42P17' then
      raise exception 'ASSERT_FAIL[MUST_STUDENT]: infinite recursion on own enrolment SELECT';
  end;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: own enrolment inaccessible (got % for %); authorization defect — do not weaken RLS',
      v_cnt, v_must_enrolment_id;
  end if;

  select count(*) into v_cnt from public.student_academic_enrolments;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: expected exactly 1 visible enrolment (own only), got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_profiles sp
  where sp.id = v_must_student_profile;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: own student_profile inaccessible (got % for %)',
      v_cnt, v_must_student_profile;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_alu_enrolment_id;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: opposite ALU enrolment leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_profiles sp
  where sp.id = v_alu_student_profile;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: opposite ALU student_profile leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.data_scopes ds on ds.id = e.scope_id
  where ds.kind = 'TEST'
    and e.scope_id is distinct from v_scope;
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: unrelated TEST enrolments leaked=%', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.student_academic_enrolments e
  left join public.data_scopes ds on ds.id = e.scope_id
  where e.scope_id is null or ds.kind = 'REAL';
  if v_cnt <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: REAL enrolments leaked=%', v_cnt;
  end if;

  v_denied := false;
  v_cnt := null;
  begin
    update public.student_academic_enrolments
      set change_reason = coalesce(change_reason, '') || ''
    where id = v_must_enrolment_id;
    get diagnostics v_cnt = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
      v_cnt := 0;
    when sqlstate '42501' then
      v_denied := true;
      v_cnt := 0;
  end;
  if coalesce(v_cnt, -1) <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: unauthorized UPDATE affected % rows', v_cnt;
  end if;

  v_denied := false;
  v_cnt := null;
  begin
    delete from public.student_academic_enrolments where id = v_must_enrolment_id;
    get diagnostics v_cnt = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
      v_cnt := 0;
    when sqlstate '42501' then
      v_denied := true;
      v_cnt := 0;
  end;
  if not v_denied and coalesce(v_cnt, -1) <> 0 then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: unauthorized DELETE affected % rows', v_cnt;
  end if;

  v_denied := false;
  begin
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id,
      status, scope_id
    ) values (
      v_inst, v_must_student_profile, v_must_student_prog, v_must_student_batch, v_must_student_sem, v_must_student_sec,
      'ACTIVE', v_scope
    );
  exception
    when insufficient_privilege then
      v_denied := true;
    when sqlstate '42501' then
      v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: unauthorized INSERT allowed';
  end if;

  if coalesce(public.notification_caller_can_manage_assignments(array[v_sample_must_assignment_id]), false) then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: manage assignments wrongly allowed';
  end if;
  if coalesce(public.is_academic_admin(), false) then
    raise exception 'ASSERT_FAIL[MUST_STUDENT]: student elevated to academic admin';
  end if;

  -- Integrity: original enrolment rows unchanged after negative mutation tests.
  execute 'reset role';
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_alu_enrolment_id
    and e.status is not distinct from v_alu_enr_status
    and e.change_reason is not distinct from v_alu_enr_reason
    and e.updated_at is not distinct from v_alu_enr_updated;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL: ALU enrolment mutated by negative student tests';
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_must_enrolment_id
    and e.status is not distinct from v_must_enr_status
    and e.change_reason is not distinct from v_must_enr_reason
    and e.updated_at is not distinct from v_must_enr_updated;
  if v_cnt <> 1 then
    raise exception 'ASSERT_FAIL: MUST enrolment mutated by negative student tests';
  end if;

  raise notice 'ALL_SECURITY_AND_ROLE_ASSERTIONS_PASSED (developer=NIKHILESH)';
  raise notice 'ASSERT_COUNTS faculty_students_exact=% dual_coord_exact_computed_at_runtime', v_faculty_students_expected;
end $$;

-- =============================================================================
-- PART D — IN-TRANSACTION INTEGRITY BEFORE ROLLBACK
-- =============================================================================
do $$
declare
  v_memberships bigint;
  v_assignments_total bigint;
  v_assignments_active bigint;
  v_enrolments bigint;
begin
  execute 'reset role';
  select count(*) into v_memberships from public.data_scope_memberships;
  select count(*) into v_assignments_total from public.faculty_assignments;
  select count(*) into v_assignments_active from public.faculty_assignments where status = 'ACTIVE';
  select count(*) into v_enrolments from public.student_academic_enrolments where status = 'ACTIVE';
  raise notice 'IN_TX_AFTER_FIXTURES memberships=% total_assign=% active_assign=% enrolments=%',
    v_memberships, v_assignments_total, v_assignments_active, v_enrolments;
  if v_memberships <> (current_setting('issm.baseline_memberships')::bigint + 5) then
    raise exception 'IN_TX_FAIL: expected baseline+5 memberships';
  end if;
  if v_assignments_total <> (current_setting('issm.baseline_assignments_total')::bigint + 2) then
    raise exception 'IN_TX_FAIL: expected baseline+2 total assignments';
  end if;
  if v_assignments_active <> (current_setting('issm.baseline_assignments_active')::bigint + 2) then
    raise exception 'IN_TX_FAIL: expected baseline+2 active assignments';
  end if;
  if v_enrolments <> current_setting('issm.baseline_enrolments')::bigint then
    raise exception 'IN_TX_FAIL: enrolments mutated unexpectedly';
  end if;
end $$;


rollback;

-- =============================================================================
-- PART E — POST-ROLLBACK INDEPENDENT LIVE VERIFICATION (read-only; outside tx)
-- Does NOT read transaction-local / session GUCs. Independently recomputes live
-- values and asserts them against the known QA baseline constants verified by
-- Part A0 (pre-exec) and Part A (in-tx). Checksums remain strict.
-- Expected:
--   memberships >= 3208 | assignments 33 (31 ACTIVE) | enrolments 3007
--   fn checksum 01e690051d46f55038fb8cc69cddfd2f (or sig twin)
--   migration ledger 3e0b019748a62932aa39e04f1384f67f | Admissions 3/3
--   target memberships 0 | dual assignments 0 | helper absent | FOR ALL restored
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
  v_admissions_missing text;
  v_target_memberships integer;
  v_dual_assigns integer;
  v_legacy_guard boolean;
  v_temp_guards integer;
  v_fn_gone boolean;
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
  where version in (
    '20261211115628',
    '20261211134359',
    '20261211140257'
  );

  select string_agg(v.version, ',' order by v.version)
    into v_admissions_missing
  from (
    values
      ('20261211115628'),
      ('20261211134359'),
      ('20261211140257')
  ) as v(version)
  where not exists (
    select 1
    from supabase_migrations.schema_migrations sm
    where sm.version = v.version
  );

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

  select count(*) into v_temp_guards
  from pg_policies
  where schemaname = 'public'
    and tablename = 'student_academic_enrolments'
    and policyname in (
      'student_academic_enrolments_scope_guard_select',
      'student_academic_enrolments_scope_guard_insert',
      'student_academic_enrolments_scope_guard_update',
      'student_academic_enrolments_scope_guard_delete'
    );

  v_fn_gone := to_regprocedure(
    'public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)'
  ) is null;

  v_atomic_exists := to_regprocedure(
    'public.save_timetable_slot_with_faculty_assignment(uuid,uuid,uuid,smallint,date,time without time zone,time without time zone,date,date,boolean,text)'
  ) is not null;

  raise notice 'POST_ROLLBACK memberships=% assignments_total=% assignments_active=% enrolments=%',
    v_memberships, v_assignments_total, v_assignments_active, v_enrolments;
  raise notice 'POST_ROLLBACK assessments=% attendance_sessions=%',
    v_assessments, v_attendance_sessions;
  raise notice 'POST_ROLLBACK fn_checksum_by_proname=% fn_checksum_by_signature=%',
    v_fn_checksum_by_name, v_fn_checksum_by_sig;
  raise notice 'POST_ROLLBACK migration_ledger_checksum=%', v_mig_checksum;
  raise notice 'POST_ROLLBACK admissions_migrations_present=%/3 missing=%',
    v_admissions_present, coalesce(v_admissions_missing, '<none>');
  raise notice 'POST_ROLLBACK target_memberships=% dual_assigns=% legacy_scope_guard=% temp_split_guards=% helper_gone=%',
    v_target_memberships, v_dual_assigns, v_legacy_guard, v_temp_guards, v_fn_gone;

  if v_memberships < 3208 then
    raise exception 'POST_ROLLBACK_FAIL: expected >=3208 memberships, got %', v_memberships;
  end if;
  if v_assignments_total <> 33 then
    raise exception 'POST_ROLLBACK_FAIL: expected exactly 33 TOTAL faculty_assignments, got %', v_assignments_total;
  end if;
  if v_assignments_active <> 31 then
    raise exception 'POST_ROLLBACK_FAIL: expected exactly 31 ACTIVE faculty_assignments, got %', v_assignments_active;
  end if;
  if v_enrolments <> 3007 then
    raise exception 'POST_ROLLBACK_FAIL: expected exactly 3007 ACTIVE enrolments, got %', v_enrolments;
  end if;
  if v_assessments <> 1 then
    raise exception 'POST_ROLLBACK_FAIL: expected exactly 1 assessment, got %', v_assessments;
  end if;
  if v_attendance_sessions <> 5 then
    raise exception 'POST_ROLLBACK_FAIL: expected exactly 5 attendance sessions, got %', v_attendance_sessions;
  end if;
  if v_fn_checksum_by_name is distinct from '01e690051d46f55038fb8cc69cddfd2f'
     and v_fn_checksum_by_sig is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_name is distinct from 'ecd26638523185a179f68cc5e4b01497'
     and v_fn_checksum_by_sig is distinct from '01e690051d46f55038fb8cc69cddfd2f' then
    raise exception 'POST_ROLLBACK_FAIL: unexpected security function checksums name=% sig=%',
      v_fn_checksum_by_name, v_fn_checksum_by_sig;
  end if;
  if v_mig_checksum is distinct from '3e0b019748a62932aa39e04f1384f67f' then
    raise exception 'POST_ROLLBACK_FAIL: migration ledger checksum % does not match expected 3e0b019748a62932aa39e04f1384f67f',
      v_mig_checksum;
  end if;
  if v_admissions_present <> 3 then
    raise exception 'POST_ROLLBACK_FAIL: Admissions migrations missing after rollback (%) - required 20261211115628,20261211134359,20261211140257',
      coalesce(v_admissions_missing, 'unknown');
  end if;
  if v_target_memberships <> 0 then
    raise exception 'POST_ROLLBACK_FAIL: target benchmark memberships remaining (%)', v_target_memberships;
  end if;
  if v_dual_assigns <> 0 then
    raise exception 'POST_ROLLBACK_FAIL: dual faculty assignment fixtures remaining (%)', v_dual_assigns;
  end if;
  if not v_legacy_guard then
    raise exception 'POST_ROLLBACK_FAIL: legacy student_academic_enrolments_scope_guard (FOR ALL) not restored';
  end if;
  if v_temp_guards <> 0 then
    raise exception 'POST_ROLLBACK_FAIL: temporary split scope_guard policies still present (%)', v_temp_guards;
  end if;
  if not v_fn_gone then
    raise exception 'POST_ROLLBACK_FAIL: temporary student_can_select_own_enrolment helper still present';
  end if;
  if v_atomic_exists then
    raise exception 'POST_ROLLBACK_FAIL: atomic timetable RPC present after rollback';
  end if;

  raise notice 'POST_ROLLBACK_OK independent_live_baseline_matches expected_checksums_and_counts (developer=NIKHILESH)';
end $$;

-- Explicit success row for Supabase SQL Editor result grid (Part E must reach here).
select
  'CONSOLIDATED_ROLLBACK_VALIDATION_PASS' as result,
  'NIKHILESH' as developer,
  'wfjfqrhrvfxhtehipnwv' as qa_project,
  '3e0b019748a62932aa39e04f1384f67f' as expected_migration_ledger_checksum,
  '01e690051d46f55038fb8cc69cddfd2f' as expected_fn_checksum_proname,
  now() as verified_at;

-- AFTER THIS SCRIPT: re-run 00_BASELINE_READONLY.sql to confirm live state unchanged.
-- NEXT: DOCUMENT_COMPLIANCE_ROLLBACK_ONLY_VALIDATION.sql

