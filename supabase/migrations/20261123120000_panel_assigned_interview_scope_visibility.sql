-- Assigned PANEL_MEMBER (and faculty panelists) must read the interview they
-- are seated on even when the interview row (and its application/applicant)
-- sits in a TEST operational scope they do not belong to.
--
-- Root cause (QA): permissive admission_interviews_select_staff already allows
-- is_assigned_interview_panel_member(id), but the restrictive
-- *_scope_guard policy still requires operational_scope_visible(scope_id).
-- Assigned panelists therefore got [] from SELECT and the detail page rendered
-- "Page not found". Inner joins to applications/applicants fail the same way.
--
-- Fix (narrow):
--   - Keep operational_scope_visible as the default gate.
--   - OR in assignment-scoped exceptions only for the exact interview /
--     application / applicant linked to an ACTIVE panel seat for auth.uid().
--   - Do not grant data_scope_membership (that would open the whole TEST scope).
--   - Do not broaden CRM browse for unassigned faculty.
--
-- Also restores service_role table grants on interview tables. Historical
-- interview migrations revoked ALL from public/anon/authenticated and re-granted
-- only to authenticated, leaving service_role without SELECT (42501) for
-- server-side jobs that use createServiceRoleClient().
--
-- Idempotent. Safe to re-run. Does not weaken unassigned access.

do $$
begin
  if to_regprocedure('public.is_assigned_interview_panel_member(uuid)') is null then
    raise exception 'panel interview scope fix requires is_assigned_interview_panel_member';
  end if;
  if to_regprocedure('public.operational_scope_visible(uuid)') is null then
    raise exception 'panel interview scope fix requires operational_scope_visible';
  end if;
end $$;

create or replace function public.is_assigned_panel_for_application(p_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admission_interviews i
    where i.application_id = p_application_id
      and i.institution_id = public.current_app_user_institution_id()
      and public.is_assigned_interview_panel_member(i.id)
  );
$$;

comment on function public.is_assigned_panel_for_application(uuid) is
  'SECURITY DEFINER. True when auth.uid() holds an ACTIVE panel seat on any interview for the application in the caller institution.';

revoke all on function public.is_assigned_panel_for_application(uuid) from public, anon;
grant execute on function public.is_assigned_panel_for_application(uuid) to authenticated;

create or replace function public.is_assigned_panel_for_applicant(p_applicant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admission_applications app
    join public.admission_interviews i
      on i.application_id = app.id
     and i.institution_id = app.institution_id
    where app.applicant_id = p_applicant_id
      and app.institution_id = public.current_app_user_institution_id()
      and public.is_assigned_interview_panel_member(i.id)
  );
$$;

comment on function public.is_assigned_panel_for_applicant(uuid) is
  'SECURITY DEFINER. True when auth.uid() holds an ACTIVE panel seat on an interview whose application belongs to the applicant.';

revoke all on function public.is_assigned_panel_for_applicant(uuid) from public, anon;
grant execute on function public.is_assigned_panel_for_applicant(uuid) to authenticated;

-- Restrictive scope guards: keep TEST isolation, allow assigned panel seats.
drop policy if exists admission_interviews_scope_guard on public.admission_interviews;
create policy admission_interviews_scope_guard
  on public.admission_interviews
  as restrictive
  for all
  to authenticated
  using (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_interview_panel_member(id)
  )
  with check (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_interview_panel_member(id)
  );

drop policy if exists admission_applications_scope_guard on public.admission_applications;
create policy admission_applications_scope_guard
  on public.admission_applications
  as restrictive
  for all
  to authenticated
  using (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_panel_for_application(id)
  )
  with check (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_panel_for_application(id)
  );

drop policy if exists admission_applicants_scope_guard on public.admission_applicants;
create policy admission_applicants_scope_guard
  on public.admission_applicants
  as restrictive
  for all
  to authenticated
  using (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_panel_for_applicant(id)
  )
  with check (
    public.operational_scope_visible(scope_id)
    or public.is_assigned_panel_for_applicant(id)
  );

-- service_role needs table privileges (bypasses RLS but not GRANTs).
grant select, insert, update on table public.admission_interviews to service_role;
grant select, insert, update on table public.admission_interview_panel_assignments to service_role;
grant select, insert, update on table public.admission_interview_evaluations to service_role;
grant select, insert, update on table public.admission_interview_evaluation_scores to service_role;
grant select, insert on table public.admission_interview_events to service_role;
grant select, insert, update on table public.admission_interview_rounds to service_role;
grant select, insert, update on table public.admission_interview_criteria to service_role;
grant execute on function public.is_assigned_interview_panel_member(uuid) to service_role;
grant execute on function public.is_assigned_panel_for_application(uuid) to service_role;
grant execute on function public.is_assigned_panel_for_applicant(uuid) to service_role;
