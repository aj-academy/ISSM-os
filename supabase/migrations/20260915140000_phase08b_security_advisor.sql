-- ISSM College OS
-- Phase 8B — Security Advisor hardening
-- Does not weaken RLS. Does not start Attendance.

-- ---------------------------------------------------------------------------
-- notification_operations: RLS was on with zero policies (fail-closed).
-- Super Admin may inspect idempotency rows for the same institution.
-- ---------------------------------------------------------------------------
grant select on table public.notification_operations to authenticated;

drop policy if exists notification_operations_select_super_admin on public.notification_operations;
create policy notification_operations_select_super_admin
on public.notification_operations
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- ---------------------------------------------------------------------------
-- Pin search_path on helpers/triggers flagged by Security Advisor.
-- ---------------------------------------------------------------------------
alter function public.set_updated_at() set search_path = public;
alter function public.current_app_user_id() set search_path = public;
alter function public.assert_same_institution_programme() set search_path = public;
alter function public.assert_batch_academic_year_institution() set search_path = public;
alter function public.assert_section_hierarchy() set search_path = public;
alter function public.assert_subject_semester_hierarchy() set search_path = public;
alter function public.assert_enrolment_hierarchy() set search_path = public;
alter function public.assert_assignment_hierarchy() set search_path = public;
alter function public.notifications_protect_immutable_columns() set search_path = public;
alter function public.timetable_times_overlap(time, time, time, time) set search_path = public;
alter function public.timetable_notification_copy(text, text, text, date, time, time, text, boolean) set search_path = public;
alter function public.handle_new_auth_user() set search_path = public;
alter function public.rls_auto_enable() set search_path = public;

-- ---------------------------------------------------------------------------
-- SECURITY DEFINER functions must not be executable by anon/public.
-- Intended RPCs stay granted to authenticated only.
-- ---------------------------------------------------------------------------
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

revoke execute on function public.current_app_user_institution_id() from public, anon;
revoke execute on function public.current_app_user_is_active() from public, anon;
revoke execute on function public.is_super_admin() from public, anon;
revoke execute on function public.is_faculty_coordinator() from public, anon;

grant execute on function public.current_app_user_institution_id() to authenticated;
grant execute on function public.current_app_user_is_active() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_faculty_coordinator() to authenticated;
