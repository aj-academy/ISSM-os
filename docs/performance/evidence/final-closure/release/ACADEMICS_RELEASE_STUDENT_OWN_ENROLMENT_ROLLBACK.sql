-- RELEASE ROLLBACK — STUDENT OWN-ENROLMENT SCOPE GUARD (manual / review-gated)
-- Source: STUDENT_OWN_ENROLMENT_SCOPE_GUARD_ROLLBACK.sql
-- =============================================================================
-- ISSM-OS â€” STUDENT OWN-ENROLMENT SCOPE GUARD (SELECT) CORRECTION
-- EXACT ROLLBACK SQL â€” NON-RECURSIVE VARIANT
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp â€” STRICTLY PROHIBITED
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
