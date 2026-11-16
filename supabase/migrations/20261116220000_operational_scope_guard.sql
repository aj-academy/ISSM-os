-- Nullable operational scope ownership.
-- Does not classify or update existing leads, enrolments, marks, placements, HR, or messages.
-- A null scope_id stays visible to non-TEST sessions, so current real users keep access.
-- TEST sessions see only scopes they belong to.
-- Service role bypasses RLS. Server jobs must verify scope before a live send.
-- Do not apply to Production or shared QA without owner approval and a verified backup.

do $$
begin
  if to_regprocedure('public.current_app_user_data_class()') is null
     or to_regclass('public.data_scopes') is null
     or to_regclass('public.data_scope_memberships') is null then
    raise exception 'operational scope guard requires the data class and scope registry migrations';
  end if;
end $$;

create or replace function public.actor_belongs_to_scope(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select target_scope is not null
     and exists (
       select 1
       from public.data_scope_memberships membership
       where membership.scope_id = target_scope
         and membership.user_id = auth.uid()
     );
$$;

create or replace function public.operational_scope_visible(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when target_scope is null
     and coalesce(public.current_app_user_data_class(), 'REAL') is distinct from 'TEST'
      then true
    else public.actor_belongs_to_scope(target_scope)
  end;
$$;

comment on function public.operational_scope_visible(uuid) is
  'Non-TEST sessions can read unclassified rows. Explicit scopes require membership. Null is not TEST.';

revoke all on function public.actor_belongs_to_scope(uuid) from public;
revoke all on function public.operational_scope_visible(uuid) from public;
grant execute on function public.actor_belongs_to_scope(uuid) to authenticated;
grant execute on function public.operational_scope_visible(uuid) to authenticated;

do $$
declare
  tbl text;
  tables text[] := array[
    'admission_leads',
    'admission_lead_followups',
    'admission_applicants',
    'admission_applications',
    'admission_communication_jobs',
    'admission_communication_attempts',
    'admission_communication_reminders',
    'admission_domain_events',
    'admission_offers',
    'admission_confirmations',
    'admission_interviews',
    'admission_vendors',
    'admission_vendor_memberships',
    'admission_whatsapp_conversations',
    'admission_whatsapp_messages',
    'student_academic_enrolments',
    'academic_attendance_sessions',
    'academic_attendance_entries',
    'academic_attendance_correction_requests',
    'academic_assessments',
    'academic_assessment_marks',
    'academic_assessment_questions',
    'academic_documents',
    'placement_student_identities',
    'placement_companies',
    'placement_drives',
    'placement_registrations',
    'placement_offers',
    'placement_joinings',
    'placement_final_selections',
    'placement_interview_sessions',
    'placement_drive_attendance',
    'hr_employees',
    'hr_attendance_import_batches',
    'hr_attendance_raw_events',
    'hr_attendance_daily_summaries',
    'notification_events',
    'email_deliveries'
  ];
begin
  foreach tbl in array tables loop
    if to_regclass('public.' || tbl) is null then
      continue;
    end if;

    execute format(
      'alter table public.%I add column if not exists scope_id uuid references public.data_scopes (id)',
      tbl
    );
    execute format(
      'create index if not exists %I on public.%I (scope_id) where scope_id is not null',
      left(tbl || '_scope_idx', 63),
      tbl
    );

    if exists (
      select 1
      from pg_class relation
      join pg_namespace namespace on namespace.oid = relation.relnamespace
      where namespace.nspname = 'public'
        and relation.relname = tbl
        and relation.relrowsecurity
    ) and exists (
      select 1
      from pg_policy policy
      join pg_class relation on relation.oid = policy.polrelid
      join pg_namespace namespace on namespace.oid = relation.relnamespace
      where namespace.nspname = 'public'
        and relation.relname = tbl
        and policy.polpermissive
    ) then
      execute format(
        'drop policy if exists %I on public.%I',
        left(tbl || '_scope_guard', 63),
        tbl
      );
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated using (public.operational_scope_visible(scope_id)) with check (public.operational_scope_visible(scope_id))',
        left(tbl || '_scope_guard', 63),
        tbl
      );
    end if;
  end loop;
end $$;
