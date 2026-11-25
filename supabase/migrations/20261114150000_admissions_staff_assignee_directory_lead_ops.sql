-- Lead-ops managers must list same-institution Admissions staff for the
-- Assign Lead dialog and assignee eligibility checks. Prior policies only
-- allowed SUPER_ADMIN (institution-wide) or own-row membership SELECT, so an
-- ADMISSIONS_ADMIN / MODULE_ADMIN could only see themselves in the picker.
--
-- Users join is also required: module-admin campus SELECT does not cover
-- counsellors without matching user_campus_access rows.

drop policy if exists admissions_staff_memberships_select_lead_ops
  on public.admissions_staff_memberships;

create policy admissions_staff_memberships_select_lead_ops
on public.admissions_staff_memberships
for select
to authenticated
using (
  public.is_admissions_lead_ops_manager()
  and institution_id = public.current_app_user_institution_id()
  and status = 'ACTIVE'
);

comment on policy admissions_staff_memberships_select_lead_ops
  on public.admissions_staff_memberships is
  'Lead-ops managers may list ACTIVE Admissions staff memberships in their own institution for assignment and eligibility.';

drop policy if exists users_select_admissions_lead_ops_staff on public.users;

create policy users_select_admissions_lead_ops_staff
on public.users
for select
to authenticated
using (
  public.is_admissions_lead_ops_manager()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = users.id
      and m.institution_id = users.institution_id
      and m.status = 'ACTIVE'
  )
);

comment on policy users_select_admissions_lead_ops_staff on public.users is
  'Lead-ops managers may read directory fields for ACTIVE Admissions staff in their institution (assignment picker / eligibility).';
