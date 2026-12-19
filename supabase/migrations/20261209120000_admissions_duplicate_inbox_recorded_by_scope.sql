-- Duplicate Inbox: record who submitted the duplicate attempt, and open select
-- access to all admissions readers. Global Super Admin / Admissions Admin
-- (source managers) see every row; other staff see only rows they recorded.

alter table public.admission_lead_duplicate_submissions
  add column if not exists recorded_by uuid references public.users (id) on delete set null;

comment on column public.admission_lead_duplicate_submissions.recorded_by is
  'Staff user who triggered the duplicate attempt (manual create / intake actor). Null for automated vendor/import paths without an actor.';

create index if not exists admission_lead_duplicate_submissions_inst_recorded_by_idx
  on public.admission_lead_duplicate_submissions (institution_id, recorded_by, received_at desc)
  where recorded_by is not null;

-- Best-effort backfill from historical STAFF:<uuid> vendor labels.
update public.admission_lead_duplicate_submissions d
set recorded_by = substring(d.vendor_label from 7)::uuid
where d.recorded_by is null
  and d.vendor_label ~* '^STAFF:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and exists (
    select 1
    from public.users u
    where u.id = substring(d.vendor_label from 7)::uuid
  );

drop policy if exists admission_lead_duplicate_submissions_select
  on public.admission_lead_duplicate_submissions;

create policy admission_lead_duplicate_submissions_select
  on public.admission_lead_duplicate_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_source_manager()
      or (
        public.is_admissions_leads_reader()
        and recorded_by = (select auth.uid())
      )
    )
  );

-- Resolve stays with ops / source managers (not every counsellor).
drop policy if exists admission_lead_duplicate_submissions_update
  on public.admission_lead_duplicate_submissions;

create policy admission_lead_duplicate_submissions_update
  on public.admission_lead_duplicate_submissions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );
