-- =============================================================================
-- PR #261 QA-ONLY installation script — Class Teacher Twice-Daily Attendance E5
-- Source: supabase/migrations/20261026120000_academic_attendance_class_teacher_twice_daily.sql
-- PR HEAD: 256b80b
--
-- TARGET: QA project wfjfqrhrvfxhtehipnwv ONLY (Supabase SQL Editor).
-- FORBIDDEN: production ulfpefapjpglqrqbmgxp. Do not run there.
--
-- Owner-operated. Not executed by automation in this preparation step.
-- Paste the ENTIRE file into the QA SQL Editor as one script.
-- On any error the transaction must abort (no partial schema + missing ledger).
--
-- Ledger format (matches repo apply tooling + observed QA names):
--   version    = '20261026120000'
--   name       = 'academic_attendance_class_teacher_twice_daily'
--   statements = text[1] holding the exact migration body (LF newlines)
--   created_by = current_user
-- Body SHA-256 (LF): 77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce
-- Top-level source statements: 43
-- =============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '300s';
set local idle_in_transaction_session_timeout = '300s';

lock table supabase_migrations.schema_migrations in share row exclusive mode;

do $issm_e5_preflight$
declare
  v_dup integer;
  v_has_version boolean;
  v_has_name boolean;
  v_has_statements boolean;
  v_has_created_by boolean;
begin
  -- Ledger structure must match expected Supabase migration history shape.
  select exists(
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'version'
  ) into v_has_version;
  select exists(
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'name'
  ) into v_has_name;
  select exists(
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'statements'
  ) into v_has_statements;
  select exists(
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'created_by'
  ) into v_has_created_by;

  if not (v_has_version and v_has_name and v_has_statements and v_has_created_by) then
    raise exception 'E5_PREFLIGHT_LEDGER_SHAPE version=% name=% statements=% created_by=%',
      v_has_version, v_has_name, v_has_statements, v_has_created_by;
  end if;

  if exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261026120000'
  ) then
    raise exception 'E5_PREFLIGHT_VERSION_EXISTS 20261026120000';
  end if;

  select count(*) into v_dup
  from (
    select version
    from supabase_migrations.schema_migrations
    group by version
    having count(*) > 1
  ) d;
  if v_dup <> 0 then
    raise exception 'E5_PREFLIGHT_DUPLICATE_VERSIONS_IN_LEDGER';
  end if;

  -- Required dependencies (owner-confirmed; re-checked here).
  if to_regclass('public.academic_attendance_sessions') is null then
    raise exception 'E5_PREFLIGHT_MISSING academic_attendance_sessions';
  end if;
  if to_regclass('public.academic_attendance_entries') is null then
    raise exception 'E5_PREFLIGHT_MISSING academic_attendance_entries';
  end if;
  if to_regclass('public.academic_attendance_correction_requests') is null then
    raise exception 'E5_PREFLIGHT_MISSING academic_attendance_correction_requests';
  end if;
  if to_regclass('public.academic_attendance_college_leave') is null then
    raise exception 'E5_PREFLIGHT_MISSING academic_attendance_college_leave';
  end if;
  if to_regclass('public.section_class_teacher_assignments') is null then
    raise exception 'E5_PREFLIGHT_MISSING section_class_teacher_assignments';
  end if;
  if to_regclass('public.faculty_assignments') is null then
    raise exception 'E5_PREFLIGHT_MISSING faculty_assignments';
  end if;
  if to_regclass('public.student_academic_enrolments') is null then
    raise exception 'E5_PREFLIGHT_MISSING student_academic_enrolments';
  end if;
  if to_regclass('public.student_profiles') is null then
    raise exception 'E5_PREFLIGHT_MISSING student_profiles';
  end if;
  if to_regclass('public.institutions') is null then
    raise exception 'E5_PREFLIGHT_MISSING institutions';
  end if;
  if to_regclass('public.sections') is null then
    raise exception 'E5_PREFLIGHT_MISSING sections';
  end if;
  if to_regclass('public.batches') is null then
    raise exception 'E5_PREFLIGHT_MISSING batches';
  end if;

  if to_regprocedure('public.faculty_has_assignment(uuid,uuid,uuid,uuid,uuid)') is null then
    raise exception 'E5_PREFLIGHT_MISSING faculty_has_assignment';
  end if;
  if to_regprocedure('public.current_faculty_profile_id()') is null then
    raise exception 'E5_PREFLIGHT_MISSING current_faculty_profile_id';
  end if;
  if to_regprocedure('public.current_app_user_institution_id()') is null then
    raise exception 'E5_PREFLIGHT_MISSING current_app_user_institution_id';
  end if;
  if to_regprocedure('public.current_app_user_is_active()') is null then
    raise exception 'E5_PREFLIGHT_MISSING current_app_user_is_active';
  end if;
  if to_regprocedure('public.operational_row_campus_visible(uuid)') is null then
    raise exception 'E5_PREFLIGHT_MISSING operational_row_campus_visible';
  end if;
  if to_regprocedure('public.is_academic_admin()') is null then
    raise exception 'E5_PREFLIGHT_MISSING is_academic_admin';
  end if;
  if to_regprocedure('public.is_faculty_coordinator()') is null then
    raise exception 'E5_PREFLIGHT_MISSING is_faculty_coordinator';
  end if;
  if to_regprocedure('public.coordinator_has_scope(uuid,uuid,uuid,uuid)') is null then
    raise exception 'E5_PREFLIGHT_MISSING coordinator_has_scope';
  end if;
  if to_regprocedure('public.academic_enrolment_section_campus_visible(uuid)') is null then
    raise exception 'E5_PREFLIGHT_MISSING academic_enrolment_section_campus_visible';
  end if;

  -- Refuse if E5 objects already present (partial prior apply).
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'academic_attendance_sessions'
      and column_name = 'class_teacher_assignment_id'
  ) then
    raise exception 'E5_PREFLIGHT_PARTIAL class_teacher_assignment_id already present';
  end if;
  if to_regprocedure('public.faculty_is_active_class_teacher_for_section(uuid,uuid,uuid,uuid,date)') is not null then
    raise exception 'E5_PREFLIGHT_PARTIAL faculty_is_active_class_teacher_for_section already present';
  end if;
  if to_regprocedure('public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)') is not null then
    raise exception 'E5_PREFLIGHT_PARTIAL academic_attendance_faculty_can_access already present';
  end if;
  if to_regprocedure('public.list_academic_attendance_session_roster(uuid)') is not null then
    raise exception 'E5_PREFLIGHT_PARTIAL list_academic_attendance_session_roster already present';
  end if;
end;
$issm_e5_preflight$;

-- -----------------------------------------------------------------------------
-- Exact source migration body (unchanged statement order and function bodies).
-- -----------------------------------------------------------------------------
-- Class Teacher TWICE_DAILY attendance.
-- Does not change faculty_has_assignment or PERIOD_WISE subject authorization.
-- faculty_assignment_id stays nullable for TWICE_DAILY and required for PERIOD_WISE.
-- Not applied to DEV or production by this migration file alone.

alter table public.academic_attendance_sessions
  add column if not exists class_teacher_assignment_id uuid
    references public.section_class_teacher_assignments (id) on delete restrict;

alter table public.academic_attendance_sessions
  drop constraint if exists academic_attendance_sessions_class_teacher_mode_check;

alter table public.academic_attendance_sessions
  add constraint academic_attendance_sessions_class_teacher_mode_check
  check (class_teacher_assignment_id is null or mode = 'TWICE_DAILY');

comment on column public.academic_attendance_sessions.class_teacher_assignment_id is
  'TWICE_DAILY provenance when the session is authorized by an active class-teacher assignment. Never used for PERIOD_WISE.';

create index if not exists academic_attendance_sessions_class_teacher_idx
  on public.academic_attendance_sessions (class_teacher_assignment_id)
  where class_teacher_assignment_id is not null;

-- Identity and assignment provenance are fixed at insert.
-- DRAFT to SUBMITTED, conduct marking, cancellation, and college leave may still
-- change lifecycle and conduct columns. They must not move the session onto
-- another institution, section, date, mode, slot, timetable row, or assignment.
-- There is no bypass. A custom GUC is not authorization: any session can set one.
-- An exceptional repair, if separately approved later, must be its own audited
-- SECURITY DEFINER procedure, executable only by a dedicated maintenance role,
-- and must not be added to this trigger. Existing historical rows stay valid
-- because the guard compares old and new values and does not backfill provenance.
create or replace function public.academic_attendance_sessions_protect_identity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.institution_id is distinct from old.institution_id
    or new.programme_id is distinct from old.programme_id
    or new.batch_id is distinct from old.batch_id
    or new.semester_id is distinct from old.semester_id
    or new.section_id is distinct from old.section_id
    or new.attendance_date is distinct from old.attendance_date
    or new.mode is distinct from old.mode
    or new.daily_slot is distinct from old.daily_slot
    or new.timetable_entry_id is distinct from old.timetable_entry_id
    or new.faculty_assignment_id is distinct from old.faculty_assignment_id
    or new.class_teacher_assignment_id is distinct from old.class_teacher_assignment_id
    or new.subject_id is distinct from old.subject_id
  then
    raise exception 'ATTENDANCE_SESSION_IDENTITY_IMMUTABLE'
      using errcode = 'P0001',
        hint = 'Session institution, academic scope, date, mode, slot, timetable, and assignment provenance cannot change after insert.';
  end if;

  return new;
end;
$$;

comment on function public.academic_attendance_sessions_protect_identity() is
  'Unconditionally rejects changes to attendance session identity and assignment provenance. No custom setting can bypass it. Does not block status, submission, conduct, or updated_at changes. Does not replace academic_attendance_sessions_protect_submitted or the entry lock trigger.';

revoke all on function public.academic_attendance_sessions_protect_identity() from public, anon;
grant execute on function public.academic_attendance_sessions_protect_identity() to authenticated;

drop trigger if exists academic_attendance_sessions_protect_identity on public.academic_attendance_sessions;
create trigger academic_attendance_sessions_protect_identity
before update on public.academic_attendance_sessions
for each row execute function public.academic_attendance_sessions_protect_identity();

create or replace function public.faculty_is_active_class_teacher_for_section(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_attendance_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section
      on section.id = assignment.section_id
    join public.batches batch
      on batch.id = section.batch_id
    join public.institutions institution
      on institution.id = assignment.institution_id
    where assignment.section_id = p_section_id
      and assignment.faculty_user_id = auth.uid()
      and public.current_faculty_profile_id() is not null
      and public.current_app_user_is_active()
      and assignment.institution_id = public.current_app_user_institution_id()
      and section.institution_id = assignment.institution_id
      and batch.programme_id = p_programme_id
      and section.batch_id = p_batch_id
      and section.semester_id = p_semester_id
      and assignment.status = 'ACTIVE'
      and institution.timezone is not null
      and public.operational_row_campus_visible(section.campus_id)
      and (assignment.effective_from at time zone institution.timezone)::date <= p_attendance_date
      and (
        assignment.effective_to is null
        or (assignment.effective_to at time zone institution.timezone)::date >= p_attendance_date
      )
  );
$$;

comment on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) is
  'ACTIVE class-teacher row for this faculty, institution, campus-visible section, and attendance date. CLOSED or future-dated rows do not authorize. Does not grant PERIOD_WISE.';

create or replace function public.faculty_is_current_class_teacher(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.institutions institution
    where institution.id = public.current_app_user_institution_id()
      and institution.timezone is not null
      and public.faculty_is_active_class_teacher_for_section(
        p_programme_id,
        p_batch_id,
        p_semester_id,
        p_section_id,
        (now() at time zone institution.timezone)::date
      )
  );
$$;

create or replace function public.academic_attendance_faculty_can_access(
  p_mode text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_attendance_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_mode = 'PERIOD_WISE' then public.faculty_has_assignment(
      p_programme_id, p_batch_id, p_semester_id, p_section_id, p_subject_id
    )
    when p_mode = 'TWICE_DAILY' then
      public.faculty_has_assignment(
        p_programme_id, p_batch_id, p_semester_id, p_section_id, null
      )
      or public.faculty_is_active_class_teacher_for_section(
        p_programme_id, p_batch_id, p_semester_id, p_section_id, p_attendance_date
      )
    else false
  end;
$$;

comment on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) is
  'PERIOD_WISE uses subject faculty assignment only. TWICE_DAILY also allows the active class teacher for that section and date.';

create or replace function public.academic_attendance_session_faculty_assigned(p_session_id uuid)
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
      and public.academic_attendance_faculty_can_access(
        s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
      )
  );
$$;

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

create or replace function public.academic_attendance_entry_session_submitted(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and e.institution_id = public.current_app_user_institution_id()
      and s.status in ('SUBMITTED', 'LOCKED')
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

create or replace function public.academic_attendance_correction_faculty_assigned(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and public.academic_attendance_faculty_can_access(
        s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
      )
  );
$$;

revoke all on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) from public, anon;
revoke all on function public.faculty_is_current_class_teacher(uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) from public, anon;

grant execute on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) to authenticated;
grant execute on function public.faculty_is_current_class_teacher(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) to authenticated;

drop policy if exists academic_attendance_sessions_select_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_select_faculty
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
);

drop policy if exists academic_attendance_sessions_insert_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_insert_faculty
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
  and created_by = auth.uid()
  and status = 'DRAFT'
  and (
    (
      faculty_assignment_id is not null
      and class_teacher_assignment_id is null
      and exists (
        select 1
        from public.faculty_assignments owned
        where owned.id = academic_attendance_sessions.faculty_assignment_id
          and owned.faculty_profile_id = public.current_faculty_profile_id()
          and owned.status = 'ACTIVE'
          and owned.institution_id = academic_attendance_sessions.institution_id
          and owned.section_id = academic_attendance_sessions.section_id
          and owned.programme_id = academic_attendance_sessions.programme_id
          and owned.batch_id = academic_attendance_sessions.batch_id
          and owned.semester_id = academic_attendance_sessions.semester_id
          and (
            academic_attendance_sessions.subject_id is null
            or owned.subject_id = academic_attendance_sessions.subject_id
          )
      )
    )
    or (
      mode = 'TWICE_DAILY'
      and faculty_assignment_id is null
      and subject_id is null
      and class_teacher_assignment_id is not null
      and exists (
        select 1
        from public.section_class_teacher_assignments assignment
        join public.institutions institution
          on institution.id = assignment.institution_id
        where assignment.id = academic_attendance_sessions.class_teacher_assignment_id
          and assignment.faculty_user_id = auth.uid()
          and assignment.institution_id = academic_attendance_sessions.institution_id
          and assignment.section_id = academic_attendance_sessions.section_id
          and assignment.status = 'ACTIVE'
          and institution.timezone is not null
          and (assignment.effective_from at time zone institution.timezone)::date
            <= academic_attendance_sessions.attendance_date
          and (
            assignment.effective_to is null
            or (assignment.effective_to at time zone institution.timezone)::date
              >= academic_attendance_sessions.attendance_date
          )
      )
    )
  )
);

drop policy if exists academic_attendance_sessions_update_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_update_faculty
on public.academic_attendance_sessions
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
  and (class_teacher_assignment_id is null or mode = 'TWICE_DAILY')
);

drop policy if exists academic_attendance_college_leave_select_faculty
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_faculty
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, null)
    or public.faculty_is_active_class_teacher_for_section(
      programme_id, batch_id, semester_id, section_id, attendance_date
    )
  )
);

drop policy if exists student_academic_enrolments_select_class_teacher
  on public.student_academic_enrolments;
create policy student_academic_enrolments_select_class_teacher
on public.student_academic_enrolments
for select to authenticated
using (
  public.current_app_user_is_active()
  and status = 'ACTIVE'
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_is_current_class_teacher(programme_id, batch_id, semester_id, section_id)
);

drop policy if exists student_profiles_select_class_teacher on public.student_profiles;
create policy student_profiles_select_class_teacher
on public.student_profiles
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.student_academic_enrolments enrolment
    where enrolment.student_profile_id = student_profiles.id
      and enrolment.institution_id = student_profiles.institution_id
      and enrolment.status = 'ACTIVE'
      and public.faculty_is_current_class_teacher(
        enrolment.programme_id,
        enrolment.batch_id,
        enrolment.semester_id,
        enrolment.section_id
      )
  )
);

-- Attendance roster for one session date.
-- The class-teacher SELECT policies above stay limited to today's ACTIVE
-- enrolments. They are not a historical roster and are not widened to CLOSED
-- rows. This function is the only extra read: it returns students whose
-- enrolment window covers this session, and only when the caller can already
-- access that session. A later covering enrolment wins the shared boundary
-- date created when progression stores the next start on the closed row.
create or replace function public.list_academic_attendance_session_roster(p_session_id uuid)
returns table (
  enrolment_id uuid,
  student_profile_id uuid,
  enrolment_status text,
  register_number text,
  full_name text,
  profile_status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    enrolment.id,
    enrolment.student_profile_id,
    enrolment.status,
    profile.register_number,
    profile.full_name,
    profile.status
  from public.academic_attendance_sessions session
  join public.student_academic_enrolments enrolment
    on enrolment.institution_id = session.institution_id
   and enrolment.programme_id = session.programme_id
   and enrolment.batch_id = session.batch_id
   and enrolment.semester_id = session.semester_id
   and enrolment.section_id = session.section_id
   and enrolment.effective_from <= session.attendance_date
   and (enrolment.effective_to is null or enrolment.effective_to >= session.attendance_date)
  join public.student_profiles profile
    on profile.id = enrolment.student_profile_id
   and profile.institution_id = enrolment.institution_id
  where session.id = p_session_id
    and session.institution_id = public.current_app_user_institution_id()
    and public.current_app_user_is_active()
    and (
      (
        public.is_academic_admin()
        and public.academic_enrolment_section_campus_visible(session.section_id)
      )
      or (
        public.is_faculty_coordinator()
        and public.coordinator_has_scope(
          session.programme_id,
          session.batch_id,
          session.semester_id,
          session.section_id
        )
      )
      or public.academic_attendance_faculty_can_access(
        session.mode,
        session.programme_id,
        session.batch_id,
        session.semester_id,
        session.section_id,
        session.subject_id,
        session.attendance_date
      )
    )
    and not exists (
      select 1
      from public.student_academic_enrolments later
      where later.student_profile_id = enrolment.student_profile_id
        and later.institution_id = enrolment.institution_id
        and later.id <> enrolment.id
        and later.effective_from > enrolment.effective_from
        and later.effective_from <= session.attendance_date
        and (later.effective_to is null or later.effective_to >= session.attendance_date)
    );
$$;

comment on function public.list_academic_attendance_session_roster(uuid) is
  'Session-date attendance roster. Does not grant generic student, profile, or CLOSED-enrolment visibility. Uses the session date for Class Teacher and Subject Faculty access. A later covering enrolment owns a shared boundary date.';

revoke all on function public.list_academic_attendance_session_roster(uuid) from public, anon;
grant execute on function public.list_academic_attendance_session_roster(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Migration history row (out-of-order version insert is intentional for QA).
-- -----------------------------------------------------------------------------
insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
values (
  '20261026120000',
  'academic_attendance_class_teacher_twice_daily',
  array[$issm_e5_body_20261026120000$-- Class Teacher TWICE_DAILY attendance.
-- Does not change faculty_has_assignment or PERIOD_WISE subject authorization.
-- faculty_assignment_id stays nullable for TWICE_DAILY and required for PERIOD_WISE.
-- Not applied to DEV or production by this migration file alone.

alter table public.academic_attendance_sessions
  add column if not exists class_teacher_assignment_id uuid
    references public.section_class_teacher_assignments (id) on delete restrict;

alter table public.academic_attendance_sessions
  drop constraint if exists academic_attendance_sessions_class_teacher_mode_check;

alter table public.academic_attendance_sessions
  add constraint academic_attendance_sessions_class_teacher_mode_check
  check (class_teacher_assignment_id is null or mode = 'TWICE_DAILY');

comment on column public.academic_attendance_sessions.class_teacher_assignment_id is
  'TWICE_DAILY provenance when the session is authorized by an active class-teacher assignment. Never used for PERIOD_WISE.';

create index if not exists academic_attendance_sessions_class_teacher_idx
  on public.academic_attendance_sessions (class_teacher_assignment_id)
  where class_teacher_assignment_id is not null;

-- Identity and assignment provenance are fixed at insert.
-- DRAFT to SUBMITTED, conduct marking, cancellation, and college leave may still
-- change lifecycle and conduct columns. They must not move the session onto
-- another institution, section, date, mode, slot, timetable row, or assignment.
-- There is no bypass. A custom GUC is not authorization: any session can set one.
-- An exceptional repair, if separately approved later, must be its own audited
-- SECURITY DEFINER procedure, executable only by a dedicated maintenance role,
-- and must not be added to this trigger. Existing historical rows stay valid
-- because the guard compares old and new values and does not backfill provenance.
create or replace function public.academic_attendance_sessions_protect_identity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.institution_id is distinct from old.institution_id
    or new.programme_id is distinct from old.programme_id
    or new.batch_id is distinct from old.batch_id
    or new.semester_id is distinct from old.semester_id
    or new.section_id is distinct from old.section_id
    or new.attendance_date is distinct from old.attendance_date
    or new.mode is distinct from old.mode
    or new.daily_slot is distinct from old.daily_slot
    or new.timetable_entry_id is distinct from old.timetable_entry_id
    or new.faculty_assignment_id is distinct from old.faculty_assignment_id
    or new.class_teacher_assignment_id is distinct from old.class_teacher_assignment_id
    or new.subject_id is distinct from old.subject_id
  then
    raise exception 'ATTENDANCE_SESSION_IDENTITY_IMMUTABLE'
      using errcode = 'P0001',
        hint = 'Session institution, academic scope, date, mode, slot, timetable, and assignment provenance cannot change after insert.';
  end if;

  return new;
end;
$$;

comment on function public.academic_attendance_sessions_protect_identity() is
  'Unconditionally rejects changes to attendance session identity and assignment provenance. No custom setting can bypass it. Does not block status, submission, conduct, or updated_at changes. Does not replace academic_attendance_sessions_protect_submitted or the entry lock trigger.';

revoke all on function public.academic_attendance_sessions_protect_identity() from public, anon;
grant execute on function public.academic_attendance_sessions_protect_identity() to authenticated;

drop trigger if exists academic_attendance_sessions_protect_identity on public.academic_attendance_sessions;
create trigger academic_attendance_sessions_protect_identity
before update on public.academic_attendance_sessions
for each row execute function public.academic_attendance_sessions_protect_identity();

create or replace function public.faculty_is_active_class_teacher_for_section(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_attendance_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section
      on section.id = assignment.section_id
    join public.batches batch
      on batch.id = section.batch_id
    join public.institutions institution
      on institution.id = assignment.institution_id
    where assignment.section_id = p_section_id
      and assignment.faculty_user_id = auth.uid()
      and public.current_faculty_profile_id() is not null
      and public.current_app_user_is_active()
      and assignment.institution_id = public.current_app_user_institution_id()
      and section.institution_id = assignment.institution_id
      and batch.programme_id = p_programme_id
      and section.batch_id = p_batch_id
      and section.semester_id = p_semester_id
      and assignment.status = 'ACTIVE'
      and institution.timezone is not null
      and public.operational_row_campus_visible(section.campus_id)
      and (assignment.effective_from at time zone institution.timezone)::date <= p_attendance_date
      and (
        assignment.effective_to is null
        or (assignment.effective_to at time zone institution.timezone)::date >= p_attendance_date
      )
  );
$$;

comment on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) is
  'ACTIVE class-teacher row for this faculty, institution, campus-visible section, and attendance date. CLOSED or future-dated rows do not authorize. Does not grant PERIOD_WISE.';

create or replace function public.faculty_is_current_class_teacher(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.institutions institution
    where institution.id = public.current_app_user_institution_id()
      and institution.timezone is not null
      and public.faculty_is_active_class_teacher_for_section(
        p_programme_id,
        p_batch_id,
        p_semester_id,
        p_section_id,
        (now() at time zone institution.timezone)::date
      )
  );
$$;

create or replace function public.academic_attendance_faculty_can_access(
  p_mode text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_attendance_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_mode = 'PERIOD_WISE' then public.faculty_has_assignment(
      p_programme_id, p_batch_id, p_semester_id, p_section_id, p_subject_id
    )
    when p_mode = 'TWICE_DAILY' then
      public.faculty_has_assignment(
        p_programme_id, p_batch_id, p_semester_id, p_section_id, null
      )
      or public.faculty_is_active_class_teacher_for_section(
        p_programme_id, p_batch_id, p_semester_id, p_section_id, p_attendance_date
      )
    else false
  end;
$$;

comment on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) is
  'PERIOD_WISE uses subject faculty assignment only. TWICE_DAILY also allows the active class teacher for that section and date.';

create or replace function public.academic_attendance_session_faculty_assigned(p_session_id uuid)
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
      and public.academic_attendance_faculty_can_access(
        s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
      )
  );
$$;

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

create or replace function public.academic_attendance_entry_session_submitted(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and e.institution_id = public.current_app_user_institution_id()
      and s.status in ('SUBMITTED', 'LOCKED')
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

create or replace function public.academic_attendance_correction_faculty_assigned(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and public.academic_attendance_faculty_can_access(
        s.mode, s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id, s.attendance_date
      )
  );
$$;

revoke all on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) from public, anon;
revoke all on function public.faculty_is_current_class_teacher(uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) from public, anon;

grant execute on function public.faculty_is_active_class_teacher_for_section(uuid, uuid, uuid, uuid, date) to authenticated;
grant execute on function public.faculty_is_current_class_teacher(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.academic_attendance_faculty_can_access(text, uuid, uuid, uuid, uuid, uuid, date) to authenticated;

drop policy if exists academic_attendance_sessions_select_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_select_faculty
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
);

drop policy if exists academic_attendance_sessions_insert_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_insert_faculty
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
  and created_by = auth.uid()
  and status = 'DRAFT'
  and (
    (
      faculty_assignment_id is not null
      and class_teacher_assignment_id is null
      and exists (
        select 1
        from public.faculty_assignments owned
        where owned.id = academic_attendance_sessions.faculty_assignment_id
          and owned.faculty_profile_id = public.current_faculty_profile_id()
          and owned.status = 'ACTIVE'
          and owned.institution_id = academic_attendance_sessions.institution_id
          and owned.section_id = academic_attendance_sessions.section_id
          and owned.programme_id = academic_attendance_sessions.programme_id
          and owned.batch_id = academic_attendance_sessions.batch_id
          and owned.semester_id = academic_attendance_sessions.semester_id
          and (
            academic_attendance_sessions.subject_id is null
            or owned.subject_id = academic_attendance_sessions.subject_id
          )
      )
    )
    or (
      mode = 'TWICE_DAILY'
      and faculty_assignment_id is null
      and subject_id is null
      and class_teacher_assignment_id is not null
      and exists (
        select 1
        from public.section_class_teacher_assignments assignment
        join public.institutions institution
          on institution.id = assignment.institution_id
        where assignment.id = academic_attendance_sessions.class_teacher_assignment_id
          and assignment.faculty_user_id = auth.uid()
          and assignment.institution_id = academic_attendance_sessions.institution_id
          and assignment.section_id = academic_attendance_sessions.section_id
          and assignment.status = 'ACTIVE'
          and institution.timezone is not null
          and (assignment.effective_from at time zone institution.timezone)::date
            <= academic_attendance_sessions.attendance_date
          and (
            assignment.effective_to is null
            or (assignment.effective_to at time zone institution.timezone)::date
              >= academic_attendance_sessions.attendance_date
          )
      )
    )
  )
);

drop policy if exists academic_attendance_sessions_update_faculty on public.academic_attendance_sessions;
create policy academic_attendance_sessions_update_faculty
on public.academic_attendance_sessions
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_faculty_can_access(
    mode, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date
  )
  and (class_teacher_assignment_id is null or mode = 'TWICE_DAILY')
);

drop policy if exists academic_attendance_college_leave_select_faculty
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_faculty
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, null)
    or public.faculty_is_active_class_teacher_for_section(
      programme_id, batch_id, semester_id, section_id, attendance_date
    )
  )
);

drop policy if exists student_academic_enrolments_select_class_teacher
  on public.student_academic_enrolments;
create policy student_academic_enrolments_select_class_teacher
on public.student_academic_enrolments
for select to authenticated
using (
  public.current_app_user_is_active()
  and status = 'ACTIVE'
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_is_current_class_teacher(programme_id, batch_id, semester_id, section_id)
);

drop policy if exists student_profiles_select_class_teacher on public.student_profiles;
create policy student_profiles_select_class_teacher
on public.student_profiles
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.student_academic_enrolments enrolment
    where enrolment.student_profile_id = student_profiles.id
      and enrolment.institution_id = student_profiles.institution_id
      and enrolment.status = 'ACTIVE'
      and public.faculty_is_current_class_teacher(
        enrolment.programme_id,
        enrolment.batch_id,
        enrolment.semester_id,
        enrolment.section_id
      )
  )
);

-- Attendance roster for one session date.
-- The class-teacher SELECT policies above stay limited to today's ACTIVE
-- enrolments. They are not a historical roster and are not widened to CLOSED
-- rows. This function is the only extra read: it returns students whose
-- enrolment window covers this session, and only when the caller can already
-- access that session. A later covering enrolment wins the shared boundary
-- date created when progression stores the next start on the closed row.
create or replace function public.list_academic_attendance_session_roster(p_session_id uuid)
returns table (
  enrolment_id uuid,
  student_profile_id uuid,
  enrolment_status text,
  register_number text,
  full_name text,
  profile_status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    enrolment.id,
    enrolment.student_profile_id,
    enrolment.status,
    profile.register_number,
    profile.full_name,
    profile.status
  from public.academic_attendance_sessions session
  join public.student_academic_enrolments enrolment
    on enrolment.institution_id = session.institution_id
   and enrolment.programme_id = session.programme_id
   and enrolment.batch_id = session.batch_id
   and enrolment.semester_id = session.semester_id
   and enrolment.section_id = session.section_id
   and enrolment.effective_from <= session.attendance_date
   and (enrolment.effective_to is null or enrolment.effective_to >= session.attendance_date)
  join public.student_profiles profile
    on profile.id = enrolment.student_profile_id
   and profile.institution_id = enrolment.institution_id
  where session.id = p_session_id
    and session.institution_id = public.current_app_user_institution_id()
    and public.current_app_user_is_active()
    and (
      (
        public.is_academic_admin()
        and public.academic_enrolment_section_campus_visible(session.section_id)
      )
      or (
        public.is_faculty_coordinator()
        and public.coordinator_has_scope(
          session.programme_id,
          session.batch_id,
          session.semester_id,
          session.section_id
        )
      )
      or public.academic_attendance_faculty_can_access(
        session.mode,
        session.programme_id,
        session.batch_id,
        session.semester_id,
        session.section_id,
        session.subject_id,
        session.attendance_date
      )
    )
    and not exists (
      select 1
      from public.student_academic_enrolments later
      where later.student_profile_id = enrolment.student_profile_id
        and later.institution_id = enrolment.institution_id
        and later.id <> enrolment.id
        and later.effective_from > enrolment.effective_from
        and later.effective_from <= session.attendance_date
        and (later.effective_to is null or later.effective_to >= session.attendance_date)
    );
$$;

comment on function public.list_academic_attendance_session_roster(uuid) is
  'Session-date attendance roster. Does not grant generic student, profile, or CLOSED-enrolment visibility. Uses the session date for Class Teacher and Subject Faculty access. A later covering enrolment owns a shared boundary date.';

revoke all on function public.list_academic_attendance_session_roster(uuid) from public, anon;
grant execute on function public.list_academic_attendance_session_roster(uuid) to authenticated;
$issm_e5_body_20261026120000$]::text[],
  current_user
);

do $issm_e5_postassert$
declare
  v_name text;
  v_card integer;
  v_sha text;
begin
  if not exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261026120000'
  ) then
    raise exception 'E5_POST_LEDGER_MISSING';
  end if;

  select name, cardinality(statements)
  into v_name, v_card
  from supabase_migrations.schema_migrations
  where version = '20261026120000';

  if v_name is distinct from 'academic_attendance_class_teacher_twice_daily' then
    raise exception 'E5_POST_LEDGER_NAME_MISMATCH got=%', v_name;
  end if;
  if v_card is distinct from 1 then
    raise exception 'E5_POST_LEDGER_STATEMENTS_CARDINALITY got=%', v_card;
  end if;

  select encode(
    extensions.digest(
      convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'),
      'sha256'
    ),
    'hex'
  )
  into v_sha
  from supabase_migrations.schema_migrations
  where version = '20261026120000';

  if v_sha is distinct from '77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce' then
    raise exception 'E5_POST_LEDGER_BODY_SHA_MISMATCH got=%', v_sha;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'academic_attendance_sessions'
      and column_name = 'class_teacher_assignment_id'
  ) then
    raise exception 'E5_POST_MISSING_COLUMN class_teacher_assignment_id';
  end if;

  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'academic_attendance_sessions'
      and c.conname = 'academic_attendance_sessions_class_teacher_mode_check'
  ) then
    raise exception 'E5_POST_MISSING_CONSTRAINT academic_attendance_sessions_class_teacher_mode_check';
  end if;

  if to_regprocedure('public.academic_attendance_sessions_protect_identity()') is null then
    raise exception 'E5_POST_MISSING_FN academic_attendance_sessions_protect_identity';
  end if;
  if to_regprocedure('public.faculty_is_active_class_teacher_for_section(uuid,uuid,uuid,uuid,date)') is null then
    raise exception 'E5_POST_MISSING_FN faculty_is_active_class_teacher_for_section';
  end if;
  if to_regprocedure('public.faculty_is_current_class_teacher(uuid,uuid,uuid,uuid)') is null then
    raise exception 'E5_POST_MISSING_FN faculty_is_current_class_teacher';
  end if;
  if to_regprocedure('public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)') is null then
    raise exception 'E5_POST_MISSING_FN academic_attendance_faculty_can_access';
  end if;
  if to_regprocedure('public.list_academic_attendance_session_roster(uuid)') is null then
    raise exception 'E5_POST_MISSING_FN list_academic_attendance_session_roster';
  end if;

  if not exists (
    select 1
    from pg_trigger tr
    join pg_class t on t.oid = tr.tgrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'academic_attendance_sessions'
      and tr.tgname = 'academic_attendance_sessions_protect_identity'
      and not tr.tgisinternal
  ) then
    raise exception 'E5_POST_MISSING_TRIGGER academic_attendance_sessions_protect_identity';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_attendance_sessions'
      and policyname = 'academic_attendance_sessions_select_faculty'
  ) then
    raise exception 'E5_POST_MISSING_POLICY academic_attendance_sessions_select_faculty';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_attendance_sessions'
      and policyname = 'academic_attendance_sessions_insert_faculty'
  ) then
    raise exception 'E5_POST_MISSING_POLICY academic_attendance_sessions_insert_faculty';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_attendance_sessions'
      and policyname = 'academic_attendance_sessions_update_faculty'
  ) then
    raise exception 'E5_POST_MISSING_POLICY academic_attendance_sessions_update_faculty';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_attendance_college_leave'
      and policyname = 'academic_attendance_college_leave_select_faculty'
  ) then
    raise exception 'E5_POST_MISSING_POLICY academic_attendance_college_leave_select_faculty';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_select_class_teacher'
  ) then
    raise exception 'E5_POST_MISSING_POLICY student_academic_enrolments_select_class_teacher';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_profiles'
      and policyname = 'student_profiles_select_class_teacher'
  ) then
    raise exception 'E5_POST_MISSING_POLICY student_profiles_select_class_teacher';
  end if;
end;
$issm_e5_postassert$;

commit;

-- If you see COMMIT success in QA SQL Editor, proceed to:
-- scripts/qa/attendance-e5/pr261-e5-qa-post-verify.sql
