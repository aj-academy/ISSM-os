-- ISSM College OS
-- P-DEMO: Placement Coordinator operational RLS / RPC access
-- Additive. Placement Head remains MODULE_ADMIN.
-- Coordinator may operate companies/drives/eligibility/registrations/attendance.

create or replace function public.is_placement_operator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_placements_admin()
    or exists (
      select 1
      from public.user_module_roles umr
      join public.roles r on r.id = umr.role_id
      join public.modules m on m.id = umr.module_id
      join public.users u on u.id = umr.user_id
      where umr.user_id = auth.uid()
        and umr.status = 'ACTIVE'
        and r.code = 'PLACEMENT_COORDINATOR'
        and m.code = 'PLACEMENTS'
        and u.status = 'ACTIVE'
    );
$$;

revoke all on function public.is_placement_operator() from public, anon;
grant execute on function public.is_placement_operator() to authenticated;

comment on function public.is_placement_operator() is
  'SECURITY DEFINER. Placement Head (is_placements_admin) or active PLACEMENT_COORDINATOR module role.';

-- Additional OR policies so Coordinator can use operational Placement tables.
-- Existing is_placements_admin policies remain for Placement Head.

drop policy if exists placement_companies_select_operator on public.placement_companies;
drop policy if exists placement_companies_insert_operator on public.placement_companies;
drop policy if exists placement_companies_update_operator on public.placement_companies;
drop policy if exists placement_drives_select_operator on public.placement_drives;
drop policy if exists placement_drives_insert_operator on public.placement_drives;
drop policy if exists placement_drives_update_operator on public.placement_drives;
drop policy if exists placement_eligibility_rules_select_operator on public.placement_eligibility_rules;
drop policy if exists placement_eligibility_generations_select_operator on public.placement_eligibility_generations;
drop policy if exists placement_eligibility_snapshots_select_operator on public.placement_eligibility_snapshots;
drop policy if exists placement_registrations_select_operator on public.placement_registrations;
drop policy if exists placement_drive_attendance_select_operator on public.placement_drive_attendance;

create policy placement_companies_select_operator
on public.placement_companies
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_companies_insert_operator
on public.placement_companies
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_companies_update_operator
on public.placement_companies
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drives_select_operator
on public.placement_drives
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drives_insert_operator
on public.placement_drives
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drives_update_operator
on public.placement_drives
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_eligibility_rules_select_operator
on public.placement_eligibility_rules
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_eligibility_generations_select_operator
on public.placement_eligibility_generations
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_eligibility_snapshots_select_operator
on public.placement_eligibility_snapshots
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_registrations_select_operator
on public.placement_registrations
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drive_attendance_select_operator
on public.placement_drive_attendance
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

-- Operational Placement RPCs: allow Placement Coordinator (keep Head via admin).
do $$
declare
  fn record;
  src text;
  new_src text;
begin
  for fn in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'create_placement_eligibility_rule_version',
        'generate_placement_eligibility_snapshot',
        'transition_placement_drive',
        'mark_placement_drive_attendance',
        'placement_drive_write_required_audit',
        'placement_eligibility_write_required_audit',
        'placement_attendance_write_required_audit'
      )
      and pg_get_functiondef(p.oid) like '%is_placements_admin%'
  loop
    src := pg_get_functiondef(fn.oid);
    new_src := replace(src, 'public.is_placements_admin()', 'public.is_placement_operator()');
    new_src := replace(new_src, 'is_placements_admin()', 'public.is_placement_operator()');
    if new_src is distinct from src then
      execute new_src;
    end if;
  end loop;
end $$;
