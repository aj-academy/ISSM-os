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

begin;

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

commit;
