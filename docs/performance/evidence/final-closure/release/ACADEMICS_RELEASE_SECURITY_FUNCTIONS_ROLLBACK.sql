-- RELEASE ROLLBACK — ACADEMICS P0 SECURITY FUNCTIONS (manual / review-gated)
-- Source: ACADEMICS_P0_SECURITY_FUNCTIONS_ROLLBACK.sql
-- NOT applied by supabase db migrate.
-- =============================================================================
-- ISSM-OS â€” ACADEMICS P0 SECURITY FUNCTIONS (EXECUTABLE ROLLBACK SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp â€” STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE ROLLBACK â€” RESTORES EXACT PREVIOUS CANONICAL DEFINITIONS
-- AND EXACT PREVIOUS EXECUTE ACLs FOR ALL 8 FUNCTIONS.
--
-- Note: Direct pg_proc dump via local .env.storage-qa.local failed with stale
-- credentials (401/28P01); definitions below are verbatim from the latest
-- canonical repository migrations. Before running FORWARD, ChatGPT should
-- verify the live pre-change snapshot notices match these 8 prior definitions.
-- =============================================================================


-- 1. Restore notification_assignment_recipients(uuid)
create or replace function public.notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (
  user_id uuid,
  to_email text,
  kind text
)
language sql
stable
security definer
set search_path = public
as $$
  with assignment as (
    select a.*
    from public.faculty_assignments a
    where a.id = p_faculty_assignment_id
      and a.institution_id = public.current_app_user_institution_id()
  )
  select u.id, u.email, 'FACULTY'::text
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
    and fp.status = 'ACTIVE'
  union
  select distinct u.id, u.email, 'STUDENT'::text
  from assignment a
  join public.student_academic_enrolments e
    on e.status = 'ACTIVE'
   and e.programme_id = a.programme_id
   and e.batch_id = a.batch_id
   and e.semester_id = a.semester_id
   and e.section_id = a.section_id
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  where u.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
$$;

revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated;

-- 2. Restore notification_caller_can_manage_assignments(uuid[])
create or replace function public.notification_caller_can_manage_assignments(p_assignment_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and p_assignment_ids is not null
    and cardinality(p_assignment_ids) > 0
    and (
      public.is_super_admin()
      or public.is_faculty_coordinator()
    )
    and not exists (
      select 1
      from unnest(p_assignment_ids) as aid(id)
      left join public.faculty_assignments a on a.id = aid.id
      where a.id is null
         or a.institution_id is distinct from public.current_app_user_institution_id()
         or (
           not public.is_super_admin()
           and not public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
         )
    )
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- 3. Restore academic_attendance_can_mark_draft_session(uuid)
create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and s.institution_id = public.current_app_user_institution_id()
      and s.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.academic_attendance_faculty_can_access(
          s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
        )
      )
  );
$$;

revoke all on function public.academic_attendance_can_mark_draft_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_mark_draft_session(uuid) to authenticated;

-- 4. Restore academic_attendance_can_staff_access_session(uuid)
create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.academic_attendance_faculty_can_access(
          s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
        )
      )
  );
$$;

revoke all on function public.academic_attendance_can_staff_access_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_staff_access_session(uuid) to authenticated;

-- 5. Restore faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
create or replace function public.faculty_has_subject_assignment_for_date(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_on_date is not null
    and p_subject_id is not null
    and public.current_app_user_is_active()
    and exists (
      select 1
      from public.faculty_assignments a
      join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.status = 'ACTIVE'
        and fp.status = 'ACTIVE'
        and a.institution_id = public.current_app_user_institution_id()
        and a.programme_id = p_programme_id
        and a.batch_id = p_batch_id
        and a.semester_id = p_semester_id
        and a.section_id = p_section_id
        and a.subject_id = p_subject_id
        and a.effective_from <= p_on_date
        and (a.effective_to is null or a.effective_to >= p_on_date)
    );
$$;

revoke all on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon;
grant execute on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  to authenticated;

-- 6. Restore academic_assessment_require_mutate_auth(...)
create or replace function public.academic_assessment_require_mutate_auth(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date,
  p_allow_faculty boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_app_user_institution_id() is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  if public.is_academic_admin() then
    return;
  end if;

  if public.is_faculty_coordinator()
     and public.coordinator_has_scope(p_programme_id, p_batch_id, p_semester_id, p_section_id) then
    return;
  end if;

  if p_allow_faculty
     and public.faculty_has_subject_assignment_for_date(
       p_programme_id,
       p_batch_id,
       p_semester_id,
       p_section_id,
       p_subject_id,
       p_on_date
     ) then
    return;
  end if;

  raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_assessment_require_mutate_auth(uuid, uuid, uuid, uuid, uuid, date, boolean)
  from public, anon, authenticated;

-- 7. Restore academic_marks_lock_completed_assessment(uuid)
create or replace function public.academic_marks_lock_completed_assessment(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_assessments;
begin
  if v_inst is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  select *
    into v_row
  from public.academic_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_row.status <> 'COMPLETED' then
    raise exception 'MARKS_ASSESSMENT_NOT_COMPLETED' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

revoke all on function public.academic_marks_lock_completed_assessment(uuid)
  from public, anon, authenticated;

-- 8. Restore academic_documents_coordinator_can_access_owner(text, uuid)
create or replace function public.academic_documents_coordinator_can_access_owner(
  p_owner_type text,
  p_owner_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and (
      (
        p_owner_type = 'STUDENT'
        and exists (
          select 1
          from public.student_academic_enrolments e
          where e.student_profile_id = p_owner_profile_id
            and e.institution_id = public.current_app_user_institution_id()
            and e.status = 'ACTIVE'
            and public.coordinator_has_scope(
              e.programme_id,
              e.batch_id,
              e.semester_id,
              e.section_id
            )
        )
      )
      or (
        p_owner_type = 'FACULTY'
        and exists (
          select 1
          from public.faculty_assignments a
          where a.faculty_profile_id = p_owner_profile_id
            and a.institution_id = public.current_app_user_institution_id()
            and a.status = 'ACTIVE'
            and public.coordinator_has_scope(
              a.programme_id,
              a.batch_id,
              a.semester_id,
              a.section_id
            )
        )
      )
    );
$$;

revoke all on function public.academic_documents_coordinator_can_access_owner(text, uuid)
  from public, anon, authenticated;
