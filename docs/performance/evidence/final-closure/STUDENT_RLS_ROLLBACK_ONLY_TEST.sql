-- =============================================================================
-- ISSM-OS — STUDENT OWN-ENROLMENT RLS — ISOLATED ROLLBACK-ONLY TEST
-- Developer: NIKHILESH
-- QA project: wfjfqrhrvfxhtehipnwv
-- Production: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-12
--
-- PURPOSE: Validate the NON-RECURSIVE Student own-enrolment scope_guard fix
--          in isolation BEFORE re-introducing it into the full consolidated
--          validation. Single BEGIN … ROLLBACK. Zero permanent mutations.
--
-- Dependency chain (why the prior proposal failed with 42P17):
--   enrolment RESTRICTIVE SELECT
--     -> invoker EXISTS(sections)
--       -> sections_select_linked EXISTS(student_academic_enrolments)
--         -> enrolment RLS again
--           => ERROR 42P17 infinite recursion
--
-- This test installs only:
--   - public.student_can_select_own_enrolment(...) SECURITY DEFINER helper
--   - split restrictive enrolment scope_guard policies (select/insert/update/delete)
-- Temporary staff memberships + dual-faculty assignments are also created inside
-- the transaction so staff visibility can be asserted, then rolled back.
--
-- Verified fixtures (ChatGPT / QA):
--   ALU Student user e15d0058-28b6-407c-8218-fa13f79515dc
--                profile 21bdba39-96ae-41e7-8dbe-cf33fee00ba7
--                enrolment bca3f160-e136-4742-934c-22e6d0130ee8
--   MUST Student user 54ac19b3-869c-4346-8ba1-c0e898ddfa03
--                 profile e0228c5e-c03c-4c66-aad2-6d300c5e0e56
--                 enrolment 16e2b91d-bab4-4e9a-804e-f6e6e185f13b
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- A. Install non-recursive correction (COMMIT stripped from FORWARD)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- B. Assertions
-- -----------------------------------------------------------------------------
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
  v_alu_assign_id uuid := '20261212-0001-4000-8000-00000000a001';
  v_must_assign_id uuid := '20261212-0002-4000-8000-00000000a002';
  v_alu_sec uuid := 'd68030f0-21ad-4cb5-a60e-a0c39b246883';
  v_must_sec uuid := '65ecda6e-2a53-436b-8920-c8b9bc9b10e2';
  v_alu_student_user uuid := 'e15d0058-28b6-407c-8218-fa13f79515dc';
  v_alu_student_profile uuid := '21bdba39-96ae-41e7-8dbe-cf33fee00ba7';
  v_alu_enrolment_id uuid := 'bca3f160-e136-4742-934c-22e6d0130ee8';
  v_must_student_user uuid := '54ac19b3-869c-4346-8ba1-c0e898ddfa03';
  v_must_student_profile uuid := 'e0228c5e-c03c-4c66-aad2-6d300c5e0e56';
  v_must_enrolment_id uuid := '16e2b91d-bab4-4e9a-804e-f6e6e185f13b';
  v_must_student_prog uuid;
  v_must_student_batch uuid;
  v_must_student_sem uuid;
  v_must_student_sec uuid;
  v_alu_student_prog uuid;
  v_alu_student_batch uuid;
  v_alu_student_sem uuid;
  v_alu_student_sec uuid;
  v_sample_real_scope_id uuid;
  v_cnt integer;
  v_cnt2 integer;
  v_denied boolean;
  v_faculty_students_expected integer;
  v_alu_enr_status text;
  v_alu_enr_reason text;
  v_alu_enr_updated timestamptz;
  v_must_enr_status text;
  v_must_enr_reason text;
  v_must_enr_updated timestamptz;
begin
  if to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is null then
    raise exception 'STUDENT_RLS_PREFLIGHT: helper missing';
  end if;

  if not exists (
    select 1 from public.data_scopes where id = v_scope and institution_id = v_inst and kind = 'TEST'
  ) then
    raise exception 'STUDENT_RLS_PREFLIGHT: benchmark TEST scope missing';
  end if;

  select ds.id into v_sample_real_scope_id
  from public.data_scopes ds
  where ds.institution_id = v_inst and ds.kind = 'REAL'
  limit 1;

  -- Verify student fixtures under postgres (no JWT / no RLS trap)
  select e.programme_id, e.batch_id, e.semester_id, e.section_id
    into v_alu_student_prog, v_alu_student_batch, v_alu_student_sem, v_alu_student_sec
  from public.student_academic_enrolments e
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  join public.sections s on s.id = e.section_id
  where e.id = v_alu_enrolment_id
    and e.student_profile_id = v_alu_student_profile
    and sp.user_id = v_alu_student_user
    and e.institution_id = v_inst
    and e.scope_id = v_scope
    and e.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and coalesce(u.data_class, 'UNKNOWN') = 'TEST'
    and s.campus_id = v_alu_campus;
  if not found then
    raise exception 'STUDENT_RLS_PREFLIGHT: ALU student fixture ineligible';
  end if;

  select e.status, e.change_reason, e.updated_at
    into v_alu_enr_status, v_alu_enr_reason, v_alu_enr_updated
  from public.student_academic_enrolments e
  where e.id = v_alu_enrolment_id;

  select e.programme_id, e.batch_id, e.semester_id, e.section_id
    into v_must_student_prog, v_must_student_batch, v_must_student_sem, v_must_student_sec
  from public.student_academic_enrolments e
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  join public.sections s on s.id = e.section_id
  where e.id = v_must_enrolment_id
    and e.student_profile_id = v_must_student_profile
    and sp.user_id = v_must_student_user
    and e.institution_id = v_inst
    and e.scope_id = v_scope
    and e.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and coalesce(u.data_class, 'UNKNOWN') = 'TEST'
    and s.campus_id = v_must_campus;
  if not found then
    raise exception 'STUDENT_RLS_PREFLIGHT: MUST student fixture ineligible';
  end if;

  select e.status, e.change_reason, e.updated_at
    into v_must_enr_status, v_must_enr_reason, v_must_enr_updated
  from public.student_academic_enrolments e
  where e.id = v_must_enrolment_id;

  select count(*) into v_faculty_students_expected
  from public.student_academic_enrolments e
  where e.status = 'ACTIVE'
    and e.scope_id = v_scope
    and e.section_id in (v_alu_sec, v_must_sec);
  if v_faculty_students_expected <= 0 then
    raise exception 'STUDENT_RLS_PREFLIGHT: dual-faculty sections have no ACTIVE enrolments';
  end if;

  -- Temporary staff memberships (rolled back) — required for operational_scope_visible
  insert into public.data_scope_memberships (scope_id, user_id)
  values
    (v_scope, v_alu_admin),
    (v_scope, v_must_admin),
    (v_scope, v_dual_admin),
    (v_scope, v_dual_coord),
    (v_scope, v_dual_fac_user)
  on conflict (scope_id, user_id) do nothing;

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
      'QA student-rls rollback-only ALU assignment', null
    ),
    (
      v_must_assign_id, v_inst, v_dual_fac_profile,
      'fe689209-ac38-4e5c-9382-c22b32979b27',
      'c8bbcf7f-c49a-4f72-9084-0f39294ded91',
      '87d487d7-1b61-4ea3-85d1-a790c051e9c3',
      v_must_sec,
      'd8f18802-43ac-44eb-abf6-274dcdf3049b',
      'ACTIVE', current_date, null, v_scope,
      'QA student-rls rollback-only MUST assignment', null
    );

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- ===== ALU ADMIN (no recursion) =====
  perform set_config('request.jwt.claim.sub', v_alu_admin::text, true);
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[ALU_ADMIN]: infinite recursion on enrolment SELECT';
  end;
  if v_cnt <> 1799 then
    raise exception 'STUDENT_RLS_FAIL[ALU_ADMIN]: ALU enrolments=% expected 1799', v_cnt;
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[ALU_ADMIN]: MUST enrolment leak=%', v_cnt;
  end if;

  -- ===== MUST ADMIN =====
  perform set_config('request.jwt.claim.sub', v_must_admin::text, true);
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[MUST_ADMIN]: infinite recursion on enrolment SELECT';
  end;
  select count(*) into v_cnt2
  from public.student_academic_enrolments e
  join public.sections s on s.id = e.section_id
  where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
  if v_cnt <> 1200 or v_cnt2 <> 0 then
    raise exception 'STUDENT_RLS_FAIL[MUST_ADMIN]: MUST=% ALU=% (exp 1200/0)', v_cnt, v_cnt2;
  end if;

  -- ===== DUAL ADMIN =====
  perform set_config('request.jwt.claim.sub', v_dual_admin::text, true);
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.status = 'ACTIVE' and s.campus_id = v_alu_campus;
    select count(*) into v_cnt2
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.status = 'ACTIVE' and s.campus_id = v_must_campus;
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[DUAL_ADMIN]: infinite recursion on enrolment SELECT';
  end;
  if v_cnt <> 1799 or v_cnt2 <> 1200 then
    raise exception 'STUDENT_RLS_FAIL[DUAL_ADMIN]: ALU=% MUST=% (exp 1799/1200)', v_cnt, v_cnt2;
  end if;

  -- ===== DUAL COORDINATOR =====
  perform set_config('request.jwt.claim.sub', v_dual_coord::text, true);
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.status = 'ACTIVE'
      and coalesce(public.coordinator_has_scope(e.programme_id, e.batch_id, e.semester_id, e.section_id), false);
    select count(*) into v_cnt2
    from public.student_academic_enrolments e
    where e.status = 'ACTIVE';
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[DUAL_COORD]: infinite recursion on enrolment SELECT';
  end;
  if v_cnt <= 0 or v_cnt2 <> v_cnt then
    raise exception 'STUDENT_RLS_FAIL[DUAL_COORD]: scoped=% visible=%', v_cnt, v_cnt2;
  end if;

  -- ===== DUAL FACULTY =====
  perform set_config('request.jwt.claim.sub', v_dual_fac_user::text, true);
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.status = 'ACTIVE' and e.section_id in (v_alu_sec, v_must_sec);
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[DUAL_FACULTY]: infinite recursion on enrolment SELECT';
  end;
  if v_cnt <> v_faculty_students_expected then
    raise exception 'STUDENT_RLS_FAIL[DUAL_FACULTY]: students=% expected %', v_cnt, v_faculty_students_expected;
  end if;

  -- ===== ALU STUDENT own enrolment =====
  perform set_config('request.jwt.claim.sub', v_alu_student_user::text, true);
  if coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: shared TEST scope wrongly membership-visible';
  end if;
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.id = v_alu_enrolment_id;
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: infinite recursion on own enrolment SELECT';
  end;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: own enrolment=% expected 1', v_cnt;
  end if;
  select count(*) into v_cnt from public.student_academic_enrolments;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: expected exactly 1 visible enrolment, got %', v_cnt;
  end if;
  select count(*) into v_cnt from public.student_academic_enrolments e where e.id = v_must_enrolment_id;
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: opposite MUST enrolment leaked=%', v_cnt;
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.data_scopes ds on ds.id = e.scope_id
  where ds.kind = 'TEST' and e.scope_id is distinct from v_scope;
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: unrelated TEST enrolments leaked=%', v_cnt;
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  left join public.data_scopes ds on ds.id = e.scope_id
  where e.scope_id is null or ds.kind = 'REAL';
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: REAL enrolments leaked=%', v_cnt;
  end if;
  if v_sample_real_scope_id is not null
     and coalesce(public.operational_scope_visible(v_sample_real_scope_id), false) then
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: REAL scope wrongly visible';
  end if;

  -- Unauthorized UPDATE: 42501 = expected privilege/RLS denial; else require 0 rows.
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
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: unauthorized UPDATE affected % rows', v_cnt;
  end if;

  -- Unauthorized DELETE: table has no DELETE grant for authenticated → expect 42501.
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
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: unauthorized DELETE affected % rows', v_cnt;
  end if;

  -- Unauthorized INSERT: expect 42501 (privilege or RLS WITH CHECK); do not swallow other errors.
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
    raise exception 'STUDENT_RLS_FAIL[ALU_STUDENT]: unauthorized INSERT allowed';
  end if;

  -- ===== MUST STUDENT own enrolment =====
  perform set_config('request.jwt.claim.sub', v_must_student_user::text, true);
  if coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: shared TEST scope wrongly membership-visible';
  end if;
  begin
    select count(*) into v_cnt
    from public.student_academic_enrolments e
    where e.id = v_must_enrolment_id;
  exception
    when sqlstate '42P17' then
      raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: infinite recursion on own enrolment SELECT';
  end;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: own enrolment=% expected 1', v_cnt;
  end if;
  select count(*) into v_cnt from public.student_academic_enrolments;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: expected exactly 1 visible enrolment, got %', v_cnt;
  end if;
  select count(*) into v_cnt from public.student_academic_enrolments e where e.id = v_alu_enrolment_id;
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: opposite ALU enrolment leaked=%', v_cnt;
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  join public.data_scopes ds on ds.id = e.scope_id
  where ds.kind = 'TEST' and e.scope_id is distinct from v_scope;
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: unrelated TEST enrolments leaked=%', v_cnt;
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  left join public.data_scopes ds on ds.id = e.scope_id
  where e.scope_id is null or ds.kind = 'REAL';
  if v_cnt <> 0 then
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: REAL enrolments leaked=%', v_cnt;
  end if;

  -- Unauthorized UPDATE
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
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: unauthorized UPDATE affected % rows', v_cnt;
  end if;

  -- Unauthorized DELETE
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
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: unauthorized DELETE affected % rows', v_cnt;
  end if;

  -- Unauthorized INSERT (42501 only; do not swallow unexpected errors)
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
    raise exception 'STUDENT_RLS_FAIL[MUST_STUDENT]: unauthorized INSERT allowed';
  end if;

  -- Integrity: original enrolment rows must be unchanged after negative mutation tests.
  execute 'reset role';
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_alu_enrolment_id
    and e.status is not distinct from v_alu_enr_status
    and e.change_reason is not distinct from v_alu_enr_reason
    and e.updated_at is not distinct from v_alu_enr_updated;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL: ALU enrolment mutated by negative tests';
  end if;
  select count(*) into v_cnt
  from public.student_academic_enrolments e
  where e.id = v_must_enrolment_id
    and e.status is not distinct from v_must_enr_status
    and e.change_reason is not distinct from v_must_enr_reason
    and e.updated_at is not distinct from v_must_enr_updated;
  if v_cnt <> 1 then
    raise exception 'STUDENT_RLS_FAIL: MUST enrolment mutated by negative tests';
  end if;

  raise notice 'STUDENT_RLS_ISOLATED_ASSERTIONS_PASSED (developer=NIKHILESH)';
end $$;

rollback;

-- -----------------------------------------------------------------------------
-- C. Post-rollback: legacy FOR ALL guard restored; helper/policies gone
-- -----------------------------------------------------------------------------
do $$
declare
  v_legacy boolean;
  v_temp integer;
  v_fn_gone boolean;
begin
  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
      and cmd = 'ALL'
      and permissive = 'RESTRICTIVE'
  ) into v_legacy;

  select count(*) into v_temp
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

  if not v_legacy then
    raise exception 'STUDENT_RLS_POST_ROLLBACK_FAIL: legacy scope_guard FOR ALL not restored';
  end if;
  if v_temp <> 0 then
    raise exception 'STUDENT_RLS_POST_ROLLBACK_FAIL: temporary split policies remain (%)', v_temp;
  end if;
  if not v_fn_gone then
    raise exception 'STUDENT_RLS_POST_ROLLBACK_FAIL: temporary helper function remains';
  end if;

  raise notice 'STUDENT_RLS_ROLLBACK_ONLY_TEST_OK policies_restored (developer=NIKHILESH)';
end $$;
