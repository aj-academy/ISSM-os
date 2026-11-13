-- P0: Counsellor lead assignment scope + reassignment audit columns.
-- Counsellors may only SELECT/UPDATE leads currently assigned to them.
-- Lead-ops managers retain institution-wide lead access.
-- Additive: does not delete lead history or rewrite authorship.

-- ---------------------------------------------------------------------------
-- Visibility helper
-- ---------------------------------------------------------------------------
create or replace function public.admissions_lead_row_visible(p_assigned_to_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when not public.is_admissions_leads_reader() then false
      when public.is_admissions_lead_ops_manager() then true
      when exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
          and m.role_code = 'COUNSELLOR'
      ) then (
        p_assigned_to_user_id is not null
        and p_assigned_to_user_id = auth.uid()
      )
      else true
    end;
$$;

comment on function public.admissions_lead_row_visible(uuid) is
  'True when the current Admissions reader may see a lead row. Counsellors are limited to assigned_to_user_id = auth.uid(); lead-ops managers see the institution; other readers keep institution-wide visibility.';

revoke all on function public.admissions_lead_row_visible(uuid) from public, anon;
grant execute on function public.admissions_lead_row_visible(uuid) to authenticated;

create or replace function public.admissions_lead_id_visible(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_leads l
    where l.id = p_lead_id
      and l.institution_id = public.current_app_user_institution_id()
      and l.deleted_at is null
      and public.admissions_lead_row_visible(l.assigned_to_user_id)
  );
$$;

comment on function public.admissions_lead_id_visible(uuid) is
  'True when the current user may access child rows for the given non-deleted lead under counsellor assignment scope.';

revoke all on function public.admissions_lead_id_visible(uuid) from public, anon;
grant execute on function public.admissions_lead_id_visible(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- admission_leads policies
-- ---------------------------------------------------------------------------
drop policy if exists admission_leads_select_reader on public.admission_leads;
create policy admission_leads_select_reader
  on public.admission_leads for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_lead_row_visible(assigned_to_user_id)
  );

drop policy if exists admission_leads_update_writer on public.admission_leads;
create policy admission_leads_update_writer
  on public.admission_leads for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and public.admissions_lead_row_visible(assigned_to_user_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and (
      public.is_admissions_lead_ops_manager()
      or assigned_to_user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Child CRM tables: follow lead visibility
-- ---------------------------------------------------------------------------
drop policy if exists admission_lead_followups_select_reader on public.admission_lead_followups;
drop policy if exists admission_lead_followups_select on public.admission_lead_followups;
create policy admission_lead_followups_select_reader
  on public.admission_lead_followups for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
    and public.admissions_lead_id_visible(lead_id)
  );

drop policy if exists admission_lead_followups_insert_writer on public.admission_lead_followups;
drop policy if exists admission_lead_followups_insert on public.admission_lead_followups;
create policy admission_lead_followups_insert_writer
  on public.admission_lead_followups for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and public.admissions_lead_id_visible(lead_id)
  );

drop policy if exists admission_lead_followups_update_writer on public.admission_lead_followups;
create policy admission_lead_followups_update_writer
  on public.admission_lead_followups for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and public.admissions_lead_id_visible(lead_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and public.admissions_lead_id_visible(lead_id)
  );

drop policy if exists admission_lead_calls_select on public.admission_lead_calls;
create policy admission_lead_calls_select
  on public.admission_lead_calls for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
    and public.admissions_lead_id_visible(lead_id)
  );

drop policy if exists admission_lead_calls_insert on public.admission_lead_calls;
create policy admission_lead_calls_insert
  on public.admission_lead_calls for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
    and staff_user_id = auth.uid()
    and public.admissions_lead_id_visible(lead_id)
  );

drop policy if exists admission_lead_assignment_events_select on public.admission_lead_assignment_events;
create policy admission_lead_assignment_events_select
  on public.admission_lead_assignment_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.admissions_lead_id_visible(lead_id)
    )
  );

-- CRM events (if present)
do $$
begin
  if to_regclass('public.admission_lead_crm_events') is not null then
    execute 'drop policy if exists admission_lead_crm_events_select on public.admission_lead_crm_events';
    execute $crm$
      create policy admission_lead_crm_events_select
        on public.admission_lead_crm_events for select to authenticated
        using (
          institution_id = public.current_app_user_institution_id()
          and public.is_admissions_leads_reader()
          and public.admissions_lead_id_visible(lead_id)
        )
    $crm$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Reassignment audit columns on assignment events
-- ---------------------------------------------------------------------------
alter table public.admission_lead_assignment_events
  add column if not exists operation_batch_id uuid,
  add column if not exists admin_remarks text,
  add column if not exists expected_previous_owner_user_id uuid references public.users (id) on delete set null;

create index if not exists admission_lead_assignment_events_batch_idx
  on public.admission_lead_assignment_events (institution_id, operation_batch_id)
  where operation_batch_id is not null;

-- ---------------------------------------------------------------------------
-- Optional institution inactivity threshold (days); default 10 in app layer
-- ---------------------------------------------------------------------------
alter table public.admission_lead_assignment_settings
  add column if not exists inactivity_threshold_days integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_lead_assignment_settings_inactivity_days_check'
  ) then
    alter table public.admission_lead_assignment_settings
      add constraint admission_lead_assignment_settings_inactivity_days_check
      check (
        inactivity_threshold_days is null
        or inactivity_threshold_days in (3, 7, 10, 15, 30)
      );
  end if;
end $$;
