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
set search_path = pg_catalog, public
as $$
  select target_scope is not null
     and exists (
       select 1
       from public.data_scope_memberships membership
       where membership.scope_id = target_scope
         and membership.user_id = auth.uid()
     );
$$;

create or replace function public.current_app_user_default_scope_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'TEST' then coalesce(
      (
        select s.id
        from public.data_scopes s
        where s.institution_id = public.current_app_user_institution_id()
          and s.kind = 'TEST'
          and s.owner_user_id = auth.uid()
        limit 1
      ),
      (
        select s.id
        from public.data_scopes s
        join public.data_scope_memberships m on m.scope_id = s.id
        where s.institution_id = public.current_app_user_institution_id()
          and s.kind = 'TEST'
          and m.user_id = auth.uid()
        order by m.created_at asc
        limit 1
      )
    )
    when coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'REAL' then (
      select s.id
      from public.data_scopes s
      where s.institution_id = public.current_app_user_institution_id()
        and s.kind = 'REAL'
      limit 1
    )
    else null::uuid
  end;
$$;

create or replace function public.operational_scope_visible(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_app_user_is_active()
     and case
       when target_scope is null then
         coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
       else exists (
         select 1
         from public.data_scopes s
         where s.id = target_scope
           and s.institution_id = public.current_app_user_institution_id()
           and (
             (
               s.kind = 'TEST'
               and coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'TEST'
               and public.actor_belongs_to_scope(target_scope)
             )
             or (
               s.kind = 'REAL'
               and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
               and (
                 public.actor_belongs_to_scope(target_scope)
                 or coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'UNKNOWN'
               )
             )
           )
       )
     end;
$$;

comment on function public.operational_scope_visible(uuid) is
  'Non-TEST sessions can read unclassified rows and institutional REAL rows. TEST scopes require explicit TEST membership. Null is not TEST.';

create or replace function public.operational_row_assign_and_guard_scope()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(auth.role(), '');
  v_actor_class text;
  v_default_scope uuid;
begin
  if v_jwt_role = 'service_role'
     or (
       auth.uid() is null
       and v_jwt_role not in ('authenticated', 'anon')
       and session_user in ('postgres', 'supabase_admin')
     ) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');

  if tg_op = 'INSERT' then
    v_default_scope := public.current_app_user_default_scope_id();
    if new.scope_id is null then
      new.scope_id := v_default_scope;
    end if;
    if v_actor_class = 'UNKNOWN' and new.scope_id is not null then
      raise exception 'UNKNOWN actors cannot assign a verified scope_id'
        using errcode = '42501';
    end if;
    if v_actor_class = 'REAL' and new.scope_id is distinct from v_default_scope then
      raise exception 'Submitted scope_id does not match actor scope'
        using errcode = '42501';
    end if;
    if v_actor_class = 'TEST'
       and (new.scope_id is null or not public.operational_scope_visible(new.scope_id)) then
      raise exception 'TEST actors must write within their own private TEST scope'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.scope_id is null and v_actor_class = 'TEST' then
      raise exception 'TEST actors cannot modify unclassified institutional records'
        using errcode = '42501';
    end if;
    if not public.operational_scope_visible(old.scope_id) then
      raise exception 'Cross-scope modification is forbidden'
        using errcode = '42501';
    end if;
    if new.scope_id is distinct from old.scope_id then
      raise exception 'scope_id cannot be changed by client'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.scope_id is null and v_actor_class = 'TEST' then
      raise exception 'TEST actors cannot delete unclassified institutional records'
        using errcode = '42501';
    end if;
    if not public.operational_scope_visible(old.scope_id) then
      raise exception 'Cross-scope deletion is forbidden'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return new;
end;
$$;

revoke all on function public.actor_belongs_to_scope(uuid) from public;
revoke all on function public.current_app_user_default_scope_id() from public;
revoke all on function public.operational_scope_visible(uuid) from public;
revoke all on function public.operational_row_assign_and_guard_scope() from public, anon, authenticated;
grant execute on function public.actor_belongs_to_scope(uuid) to authenticated;
grant execute on function public.current_app_user_default_scope_id() to authenticated;
grant execute on function public.operational_scope_visible(uuid) to authenticated;

do $$
declare
  tbl text;
  tables text[] := array[
    'admission_leads',
    'admission_lead_followups',
    'admission_lead_calls',
    'admission_crm_tasks',
    'admission_counsellor_discussions',
    'admission_fee_discussions',
    'admission_applicants',
    'admission_applications',
    'admission_application_documents',
    'admission_eligibility_reviews',
    'admission_assessment_attempts',
    'admission_met_attempts',
    'admission_r1_decisions',
    'admission_selection_decisions',
    'admission_communication_jobs',
    'admission_communication_job_recipients',
    'admission_communication_attempts',
    'admission_communication_reminders',
    'admission_domain_events',
    'admission_offers',
    'admission_confirmations',
    'admission_student_handovers',
    'admission_interviews',
    'admission_vendors',
    'admission_vendor_memberships',
    'admission_lead_import_batches',
    'admission_lead_import_rows',
    'admission_application_import_batches',
    'admission_integration_batches',
    -- Intake events are written by external providers with the service role (no actor),
    -- so they keep NULL scope_id. Rows already marked is_test are the deterministic
    -- TEST backfill source; authenticated reads still go through the restrictive guard.
    'admission_integration_intake_events',
    'admission_whatsapp_conversations',
    'admission_whatsapp_messages',
    'institution_email_drafts',
    'student_academic_enrolments',
    'faculty_assignments',
    'timetable_entries',
    'timetable_exceptions',
    'academic_attendance_sessions',
    'academic_attendance_entries',
    'academic_attendance_correction_requests',
    'academic_assessments',
    'academic_assessment_marks',
    'academic_assessment_mark_correction_requests',
    'academic_assessment_questions',
    'academic_documents',
    'academic_document_submissions',
    'academic_announcements',
    'academic_houses',
    'student_house_assignments',
    'academic_house_mentor_assignments',
    'section_class_teacher_assignments',
    'import_jobs',
    'import_job_rows',
    'placement_student_identities',
    'placement_student_qualifications',
    'placement_student_imports',
    'placement_student_import_rows',
    'placement_companies',
    'placement_drives',
    'placement_eligibility_rules',
    'placement_eligibility_generations',
    'placement_eligibility_snapshots',
    'placement_candidate_inclusions',
    'placement_registrations',
    'placement_assessments',
    'placement_assessment_participants',
    'placement_assessment_results',
    'placement_selection_stages',
    'placement_selection_candidates',
    'placement_selection_decisions',
    'placement_offers',
    'placement_offer_letter_documents',
    'placement_joinings',
    'placement_final_selections',
    'placement_final_selection_results',
    'placement_interview_sessions',
    'placement_interview_panelists',
    'placement_interview_appointments',
    'placement_drive_attendance',
    'placement_mentors',
    'hr_employees',
    'hr_attendance_import_batches',
    'hr_attendance_raw_events',
    'hr_attendance_source_rows',
    'hr_attendance_daily_summaries',
    'notification_events',
    'notifications',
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
      left(tbl || '_data_scope_idx', 63),
      tbl
    );
    execute format(
      'drop trigger if exists %I on public.%I',
      left(tbl || '_scope_assign_guard', 63),
      tbl
    );
    execute format(
      'create trigger %I before insert or update or delete on public.%I for each row execute function public.operational_row_assign_and_guard_scope()',
      left(tbl || '_scope_assign_guard', 63),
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
