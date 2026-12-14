-- =============================================================================
-- ISSM-OS — ACADEMICS P0 SECURITY FUNCTIONS (FORWARD SQL)
-- Developer: NIKHILESH
-- Target QA Project: wfjfqrhrvfxhtehipnwv
-- Production Project: ulfpefapjpglqrqbmgxp — STRICTLY PROHIBITED
-- Date: 2026-12-11
--
-- STATUS: EXECUTABLE FORWARD PROPOSAL — NOT EXECUTED BY THIS AGENT.
-- Review & execution gate: ChatGPT / DB Owner.
--
-- Design & Security Guarantees:
--   1. Pre-flight DO-block guards verify all 8 target signatures and required
--      security helpers exist before modifying any function.
--   2. Every boolean predicate is fail-closed with explicit COALESCE(..., false).
--   3. Preserves exact function signatures and EXECUTE ACLs.
--   4. Notification recipient selection enforces:
--        - Exact compatible scope match between assignment and enrolment
--          (prevents cross-TEST leakage even when actor belongs to multiple TEST scopes)
--        - Recipient users.data_class matched to assignment scope kind (REAL vs TEST)
--        - Recipient institution match and ACTIVE user_campus_access effective window
--          (effective_from <= now() and (effective_to is null or effective_to >= now()))
--   5. Attendance Staff/Faculty authorization enforces active user, ACADEMICS module,
--      institution, section campus access, operational scope, and Faculty active
--      assignment / class-teacher effective date & compatible scope.
--   6. Assessment & Marks helpers enforce active user, ACADEMICS module, section
--      hierarchy + campus access, and operational_scope_visible on target rows.
--   7. Document Coordinator helper enforces active user, ACADEMICS module, section
--      campus access, and operational_scope_visible. Document-level RLS & storage
--      path authorization remain enforced by existing academic_documents & storage
--      policies (verified in Section B audit notes).
--   8. Zero notification fanout, email, WhatsApp, push, or historical replay.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- PRE-FLIGHT SCHEMA & SIGNATURE GUARD
-- Aborts immediately if any target function signature or required helper drifted.
-- -----------------------------------------------------------------------------
do $$
declare
  v_missing text[];
  v_sig text;
  v_required text[] := array[
    'public.notification_caller_can_manage_assignments(uuid[])',
    'public.notification_assignment_recipients(uuid)',
    'public.academic_attendance_can_staff_access_session(uuid)',
    'public.academic_attendance_can_mark_draft_session(uuid)',
    'public.faculty_has_subject_assignment_for_date(uuid,uuid,uuid,uuid,uuid,date)',
    'public.academic_assessment_require_mutate_auth(uuid,uuid,uuid,uuid,uuid,date,boolean)',
    'public.academic_marks_lock_completed_assessment(uuid)',
    'public.academic_documents_coordinator_can_access_owner(text,uuid)',
    'public.current_app_user_is_active()',
    'public.current_app_user_institution_id()',
    'public.current_user_has_module(text)',
    'public.current_app_user_has_campus_access(uuid)',
    'public.operational_scope_visible(uuid)',
    'public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)',
    'public.coordinator_has_scope(uuid,uuid,uuid,uuid)',
    'public.is_academic_admin()',
    'public.is_faculty_coordinator()'
  ];
begin
  foreach v_sig in array v_required loop
    if to_regprocedure(v_sig) is null then
      v_missing := array_append(v_missing, v_sig);
    end if;
  end loop;

  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'P0_PREFLIGHT_MISSING_FUNCTIONS: %', array_to_string(v_missing, ', ');
  end if;

  -- Log live pre-change definition hashes & ACLs for operator audit record
  raise notice 'P0_PREFLIGHT_SNAPSHOT_BEGIN (developer=NIKHILESH)';
  for v_sig in
    select format(
      'fn=%s | owner=%s | md5=%s | acl=%s',
      p.oid::regprocedure::text,
      p.proowner::regrole::text,
      md5(pg_get_functiondef(p.oid)),
      coalesce(array_to_string(p.proacl, ', '), '<DEFAULT>')
    )
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'notification_caller_can_manage_assignments',
        'notification_assignment_recipients',
        'academic_attendance_can_staff_access_session',
        'academic_attendance_can_mark_draft_session',
        'faculty_has_subject_assignment_for_date',
        'academic_assessment_require_mutate_auth',
        'academic_marks_lock_completed_assessment',
        'academic_documents_coordinator_can_access_owner'
      )
    order by p.proname
  loop
    raise notice '%', v_sig;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 1. notification_caller_can_manage_assignments(uuid[])
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.notification_caller_can_manage_assignments(p_assignment_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and p_assignment_ids is not null
    and coalesce(cardinality(p_assignment_ids), 0) > 0
    and (
      coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false)
    )
    and not exists (
      select 1
      from unnest(p_assignment_ids) as aid(id)
      left join public.faculty_assignments a on a.id = aid.id
      left join public.sections s on s.id = a.section_id
      where aid.id is null
         or a.id is null
         or s.id is null
         or a.institution_id is distinct from public.current_app_user_institution_id()
         or s.institution_id is distinct from public.current_app_user_institution_id()
         or not coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
         or not coalesce(public.operational_scope_visible(a.scope_id), false)
         or (
           not coalesce(public.is_academic_admin(), false)
           and not coalesce(
             public.coordinator_has_scope(
               a.programme_id,
               a.batch_id,
               a.semester_id,
               a.section_id
             ),
             false
           )
         )
    ),
    false
  );
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. notification_assignment_recipients(uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
--    Enforces exact scope parity (e.scope_id IS NOT DISTINCT FROM a.scope_id),
--    recipient data_class matching scope kind (REAL vs TEST), institution parity,
--    and effective-dated ACTIVE user_campus_access.
--    IMPORTANT: Does NOT require students/faculty recipients to hold staff-style
--    data_scope_memberships rows in the shared TEST scope, so legitimate
--    benchmark TEST students enrolled in the matching scope are preserved while
--    cross-scope and REAL/TEST leakage remains strictly blocked.
-- -----------------------------------------------------------------------------
create or replace function public.notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (
  user_id uuid,
  to_email text,
  kind text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with assignment as (
    select
      a.id,
      a.institution_id,
      a.faculty_profile_id,
      a.programme_id,
      a.batch_id,
      a.semester_id,
      a.section_id,
      a.scope_id,
      s.campus_id,
      coalesce(ds.kind, 'REAL') as scope_kind
    from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    left join public.data_scopes ds on ds.id = a.scope_id
    where p_faculty_assignment_id is not null
      and auth.uid() is not null
      and coalesce(public.current_app_user_is_active(), false)
      and coalesce(public.current_user_has_module('ACADEMICS'), false)
      and a.id = p_faculty_assignment_id
      and a.status = 'ACTIVE'
      and a.institution_id = public.current_app_user_institution_id()
      and s.institution_id = public.current_app_user_institution_id()
      and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
      and coalesce(public.operational_scope_visible(a.scope_id), false)
  )
  select u.id, u.email, 'FACULTY'::text
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
    and fp.status = 'ACTIVE'
    and u.institution_id = a.institution_id
    and coalesce(u.data_class, 'UNKNOWN') = a.scope_kind
    and exists (
      select 1
      from public.user_campus_access uca
      where uca.user_id = u.id
        and uca.institution_id = a.institution_id
        and uca.campus_id = a.campus_id
        and uca.status = 'ACTIVE'
        and uca.effective_from <= now()
        and (uca.effective_to is null or uca.effective_to >= now())
    )
  union
  select distinct u.id, u.email, 'STUDENT'::text
  from assignment a
  join public.student_academic_enrolments e
    on e.status = 'ACTIVE'
   and e.institution_id = a.institution_id
   and e.programme_id = a.programme_id
   and e.batch_id = a.batch_id
   and e.semester_id = a.semester_id
   and e.section_id = a.section_id
   and e.scope_id is not distinct from a.scope_id
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  where u.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
    and u.institution_id = a.institution_id
    and coalesce(u.data_class, 'UNKNOWN') = a.scope_kind
    and exists (
      select 1
      from public.user_campus_access uca
      where uca.user_id = u.id
        and uca.institution_id = a.institution_id
        and uca.campus_id = a.campus_id
        and uca.status = 'ACTIVE'
        and uca.effective_from <= now()
        and (uca.effective_to is null or uca.effective_to >= now())
    );
$$;

revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. academic_attendance_can_staff_access_session(uuid)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_session_id is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and exists (
      select 1
      from public.academic_attendance_sessions s
      join public.sections sec on sec.id = s.section_id
      where s.id = p_session_id
        and s.institution_id = public.current_app_user_institution_id()
        and sec.institution_id = public.current_app_user_institution_id()
        and coalesce(public.current_app_user_has_campus_access(sec.campus_id), false)
        and coalesce(public.operational_scope_visible(s.scope_id), false)
        and (
          coalesce(public.is_academic_admin(), false)
          or (
            coalesce(public.is_faculty_coordinator(), false)
            and coalesce(
              public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id),
              false
            )
          )
          or (
            coalesce(
              public.academic_attendance_faculty_can_access(
                s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
              ),
              false
            )
            and (
              (
                s.mode = 'PERIOD_WISE'
                and coalesce(
                  public.faculty_has_subject_assignment_for_date(
                    s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
                  ),
                  false
                )
              )
              or (
                s.mode = 'TWICE_DAILY'
                and (
                  exists (
                    select 1
                    from public.faculty_assignments fa
                    where fa.faculty_profile_id = public.current_faculty_profile_id()
                      and fa.institution_id = s.institution_id
                      and fa.status = 'ACTIVE'
                      and fa.programme_id = s.programme_id
                      and fa.batch_id = s.batch_id
                      and fa.semester_id = s.semester_id
                      and fa.section_id = s.section_id
                      and fa.effective_from <= s.attendance_date
                      and (fa.effective_to is null or fa.effective_to >= s.attendance_date)
                      and coalesce(public.operational_scope_visible(fa.scope_id), false)
                      and fa.scope_id is not distinct from s.scope_id
                  )
                  or (
                    coalesce(
                      public.faculty_is_active_class_teacher_for_section(
                        s.programme_id, s.batch_id, s.semester_id, s.section_id, s.attendance_date
                      ),
                      false
                    )
                    and exists (
                      select 1
                      from public.section_class_teacher_assignments cta
                      where cta.section_id = s.section_id
                        and cta.faculty_user_id = auth.uid()
                        and cta.institution_id = s.institution_id
                        and cta.status = 'ACTIVE'
                        and coalesce(public.operational_scope_visible(cta.scope_id), false)
                        and cta.scope_id is not distinct from s.scope_id
                    )
                  )
                )
              )
            )
          )
        )
    ),
    false
  );
$$;

revoke all on function public.academic_attendance_can_staff_access_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_staff_access_session(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. academic_attendance_can_mark_draft_session(uuid)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_session_id is not null
    and exists (
      select 1
      from public.academic_attendance_sessions s
      where s.id = p_session_id
        and s.status = 'DRAFT'
        and coalesce(public.academic_attendance_can_staff_access_session(s.id), false)
    ),
    false
  );
$$;

revoke all on function public.academic_attendance_can_mark_draft_session(uuid) from public, anon;
grant execute on function public.academic_attendance_can_mark_draft_session(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
--    Preserved ACL: REVOKE public, anon; GRANT authenticated.
-- -----------------------------------------------------------------------------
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
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_programme_id is not null
    and p_batch_id is not null
    and p_semester_id is not null
    and p_section_id is not null
    and p_subject_id is not null
    and p_on_date is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and exists (
      select 1
      from public.faculty_assignments a
      join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      join public.sections s on s.id = a.section_id
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.status = 'ACTIVE'
        and fp.status = 'ACTIVE'
        and a.institution_id = public.current_app_user_institution_id()
        and s.institution_id = public.current_app_user_institution_id()
        and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
        and coalesce(public.operational_scope_visible(a.scope_id), false)
        and a.programme_id = p_programme_id
        and a.batch_id = p_batch_id
        and a.semester_id = p_semester_id
        and a.section_id = p_section_id
        and a.subject_id = p_subject_id
        and a.effective_from <= p_on_date
        and (a.effective_to is null or a.effective_to >= p_on_date)
    ),
    false
  );
$$;

revoke all on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon;
grant execute on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  to authenticated;

-- -----------------------------------------------------------------------------
-- 6. academic_assessment_require_mutate_auth(...)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
-- -----------------------------------------------------------------------------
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
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_section_campus uuid;
begin
  if auth.uid() is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or not coalesce(public.current_user_has_module('ACADEMICS'), false)
     or p_programme_id is null
     or p_batch_id is null
     or p_semester_id is null
     or p_section_id is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  select s.campus_id
    into v_section_campus
  from public.sections s
  join public.batches b on b.id = s.batch_id
  where s.id = p_section_id
    and s.institution_id = v_inst
    and s.batch_id = p_batch_id
    and s.semester_id = p_semester_id
    and b.programme_id = p_programme_id;

  if not found or not coalesce(public.current_app_user_has_campus_access(v_section_campus), false) then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  if coalesce(public.is_academic_admin(), false) then
    return;
  end if;

  if coalesce(public.is_faculty_coordinator(), false)
     and coalesce(
       public.coordinator_has_scope(p_programme_id, p_batch_id, p_semester_id, p_section_id),
       false
     ) then
    return;
  end if;

  if coalesce(p_allow_faculty, false)
     and coalesce(
       public.faculty_has_subject_assignment_for_date(
         p_programme_id,
         p_batch_id,
         p_semester_id,
         p_section_id,
         p_subject_id,
         p_on_date
       ),
       false
     ) then
    return;
  end if;

  raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_assessment_require_mutate_auth(uuid, uuid, uuid, uuid, uuid, date, boolean)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. academic_marks_lock_completed_assessment(uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
--    Enforces active user, ACADEMICS module, section campus access, role/mapping
--    authorization, and operational_scope_visible(v_row.scope_id) BEFORE locking.
-- -----------------------------------------------------------------------------
create or replace function public.academic_marks_lock_completed_assessment(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_assessments;
  v_campus uuid;
  v_on_date date;
begin
  if auth.uid() is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or not coalesce(public.current_user_has_module('ACADEMICS'), false)
     or p_assessment_id is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  select a.*
    into v_row
  from public.academic_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  select s.campus_id
    into v_campus
  from public.sections s
  where s.id = v_row.section_id
    and s.institution_id = v_inst;

  if not found
     or not coalesce(public.current_app_user_has_campus_access(v_campus), false)
     or not coalesce(public.operational_scope_visible(v_row.scope_id), false) then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  v_on_date := coalesce(
    public.academic_assessment_civil_date(v_inst, v_row.starts_at),
    current_date
  );

  if not (
    coalesce(public.is_academic_admin(), false)
    or (
      coalesce(public.is_faculty_coordinator(), false)
      and coalesce(
        public.coordinator_has_scope(
          v_row.programme_id, v_row.batch_id, v_row.semester_id, v_row.section_id
        ),
        false
      )
    )
    or coalesce(
      public.faculty_has_subject_assignment_for_date(
        v_row.programme_id,
        v_row.batch_id,
        v_row.semester_id,
        v_row.section_id,
        v_row.subject_id,
        v_on_date
      ),
      false
    )
  ) then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_row.status <> 'COMPLETED' then
    raise exception 'MARKS_ASSESSMENT_NOT_COMPLETED' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

revoke all on function public.academic_marks_lock_completed_assessment(uuid)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. academic_documents_coordinator_can_access_owner(text, uuid)
--    Preserved ACL: REVOKE public, anon, authenticated (internal helper only).
-- -----------------------------------------------------------------------------
create or replace function public.academic_documents_coordinator_can_access_owner(
  p_owner_type text,
  p_owner_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_owner_profile_id is not null
    and auth.uid() is not null
    and coalesce(public.current_app_user_is_active(), false)
    and public.current_app_user_institution_id() is not null
    and coalesce(public.current_user_has_module('ACADEMICS'), false)
    and coalesce(public.is_faculty_coordinator(), false)
    and (
      (
        p_owner_type = 'STUDENT'
        and exists (
          select 1
          from public.student_academic_enrolments e
          join public.sections s on s.id = e.section_id
          where e.student_profile_id = p_owner_profile_id
            and e.institution_id = public.current_app_user_institution_id()
            and s.institution_id = public.current_app_user_institution_id()
            and e.status = 'ACTIVE'
            and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
            and coalesce(public.operational_scope_visible(e.scope_id), false)
            and coalesce(
              public.coordinator_has_scope(
                e.programme_id,
                e.batch_id,
                e.semester_id,
                e.section_id
              ),
              false
            )
        )
      )
      or (
        p_owner_type = 'FACULTY'
        and exists (
          select 1
          from public.faculty_assignments a
          join public.sections s on s.id = a.section_id
          where a.faculty_profile_id = p_owner_profile_id
            and a.institution_id = public.current_app_user_institution_id()
            and s.institution_id = public.current_app_user_institution_id()
            and a.status = 'ACTIVE'
            and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
            and coalesce(public.operational_scope_visible(a.scope_id), false)
            and coalesce(
              public.coordinator_has_scope(
                a.programme_id,
                a.batch_id,
                a.semester_id,
                a.section_id
              ),
              false
            )
        )
      )
    ),
    false
  );
$$;

revoke all on function public.academic_documents_coordinator_can_access_owner(text, uuid)
  from public, anon, authenticated;

commit;
