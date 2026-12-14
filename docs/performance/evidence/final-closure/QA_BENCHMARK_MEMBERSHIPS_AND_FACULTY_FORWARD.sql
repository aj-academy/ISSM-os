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

begin;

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

commit;
