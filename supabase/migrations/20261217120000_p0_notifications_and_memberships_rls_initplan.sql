-- [NIKHILESH] P0 Production Performance Optimization: RLS InitPlan wrapping
-- Evidence from Production pg_stat_statements (17 Dec 2026):
--   1. public.notifications list + unread count: 4,537 calls, 3,210,178 ms total (803ms / 612ms mean, up to 7,980ms timeout)
--   2. public.admissions_staff_memberships: 694 calls, 366,037 ms total (527ms mean, up to 5,813ms)
--   3. public.users: 16,995,106 index scans driven by per-row RLS helper evaluation
--
-- Wrapping auth.uid(), current_app_user_institution_id(), current_app_user_is_active(),
-- current_user_has_module(), is_admissions_lead_ops_manager(), and is_admissions_super_admin()
-- in scalar subqueries (InitPlan) evaluates each helper ONCE per statement instead of per row,
-- preserving 100% identical RLS authorization and REAL/TEST isolation semantics.

begin;

-- 1. public.notifications
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own
  on public.notifications
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and institution_id = (select public.current_app_user_institution_id())
    and (select public.current_app_user_is_active())
  );

drop policy if exists notifications_update_own_read on public.notifications;
create policy notifications_update_own_read
  on public.notifications
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and institution_id = (select public.current_app_user_institution_id())
    and (select public.current_app_user_is_active())
  )
  with check (
    user_id = (select auth.uid())
    and institution_id = (select public.current_app_user_institution_id())
    and (select public.current_app_user_is_active())
  );

-- 2. public.admissions_staff_memberships
drop policy if exists admissions_staff_memberships_select_own on public.admissions_staff_memberships;
create policy admissions_staff_memberships_select_own
  on public.admissions_staff_memberships
  for select
  to authenticated
  using (
    (select public.current_app_user_is_active())
    and (select public.current_user_has_module('ADMISSIONS'))
    and user_id = (select auth.uid())
    and status = 'ACTIVE'
    and institution_id = (select public.current_app_user_institution_id())
  );

drop policy if exists admissions_staff_memberships_select_lead_ops on public.admissions_staff_memberships;
create policy admissions_staff_memberships_select_lead_ops
  on public.admissions_staff_memberships
  for select
  to authenticated
  using (
    (select public.is_admissions_lead_ops_manager())
    and institution_id = (select public.current_app_user_institution_id())
    and status = 'ACTIVE'
  );

drop policy if exists admissions_staff_memberships_select_super_admin on public.admissions_staff_memberships;
create policy admissions_staff_memberships_select_super_admin
  on public.admissions_staff_memberships
  for select
  to authenticated
  using (
    (select public.is_admissions_super_admin())
    and institution_id = (select public.current_app_user_institution_id())
  );

drop policy if exists admissions_staff_memberships_update_super_admin on public.admissions_staff_memberships;
create policy admissions_staff_memberships_update_super_admin
  on public.admissions_staff_memberships
  for update
  to authenticated
  using (
    (select public.is_admissions_super_admin())
    and institution_id = (select public.current_app_user_institution_id())
  )
  with check (
    (select public.is_admissions_super_admin())
    and institution_id = (select public.current_app_user_institution_id())
  );

commit;
