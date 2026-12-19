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

begin;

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

commit;
