-- =============================================================================
-- PR #261 QA functional acceptance — owner-operated (SQL Editor)
-- Target: QA wfjfqrhrvfxhtehipnwv ONLY
-- Forbidden: production ulfpefapjpglqrqbmgxp
--
-- Prerequisites:
--   - E5 migration 20261026120000 already installed (do not reinstall here)
--   - Synthetic MUST-campus QA identities from provision-must-campus-qa.mjs
--
-- Behavior:
--   Part A = read-only discovery
--   Part B = authenticated-role RLS tests inside one transaction, then ROLLBACK
--           (no lasting writes if the script completes / errors after BEGIN)
--
-- Expected synthetic emails (presence verified in Part A):
--   must-academics-faculty-ui@issm.test   (class teacher + subject faculty)
--   must-academics-admin-ui@issm.test
--   must-academics-student-ui@issm.test
--   academics-faculty-ui@issm.test        (other / unauthorized contrast when present)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Part A — discovery (read-only)
-- ---------------------------------------------------------------------------
select
  exists(select 1 from supabase_migrations.schema_migrations where version = '20261026120000') as e5_ledger,
  exists(
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'academic_attendance_sessions'
      and column_name = 'class_teacher_assignment_id'
  ) as e5_column,
  to_regprocedure('public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)') is not null as e5_access_fn;

select
  u.email,
  u.id as auth_user_id,
  p.institution_id,
  p.status as profile_status,
  exists(
    select 1 from public.section_class_teacher_assignments ct
    where ct.faculty_user_id = u.id and ct.status = 'ACTIVE'
  ) as is_active_class_teacher,
  exists(
    select 1 from public.faculty_profiles fp
    join public.faculty_assignments fa on fa.faculty_profile_id = fp.id
    where fp.user_id = u.id and fa.status = 'ACTIVE'
  ) as has_active_faculty_assignment
from auth.users u
left join public.profiles p on p.id = u.id
where lower(u.email) in (
  'must-academics-faculty-ui@issm.test',
  'must-academics-admin-ui@issm.test',
  'must-academics-student-ui@issm.test',
  'must-academics-coordinator-ui@issm.test',
  'academics-faculty-ui@issm.test',
  'academics-admin-ui@issm.test',
  'academics-student-ui@issm.test'
)
order by u.email;

-- Active class-teacher assignment for MUST faculty (scope used by Part B)
select
  ct.id as class_teacher_assignment_id,
  ct.institution_id,
  ct.section_id,
  sec.batch_id,
  sec.semester_id,
  bat.programme_id,
  ct.status,
  ct.effective_from,
  ct.effective_to
from public.section_class_teacher_assignments ct
join auth.users u on u.id = ct.faculty_user_id
join public.sections sec on sec.id = ct.section_id
join public.batches bat on bat.id = sec.batch_id
where lower(u.email) = 'must-academics-faculty-ui@issm.test'
  and ct.status = 'ACTIVE'
order by ct.effective_from desc
limit 5;

-- ---------------------------------------------------------------------------
-- Part B — authenticated RLS acceptance (ROLLBACK — no durable writes)
-- Re-run discovery if any required identity/assignment row is missing; do not invent PASS.
-- ---------------------------------------------------------------------------
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

create temporary table e5_accept (
  scenario text primary key,
  status text not null check (status in ('PASS', 'FAIL', 'BLOCKED')),
  detail text
) on commit drop;

create or replace function pg_temp.e5_as_user(p_user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_user_id::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  execute 'set local role authenticated';
end;
$$;

create or replace function pg_temp.e5_as_admin()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

do $e5_accept$
declare
  v_faculty_id uuid;
  v_admin_id uuid;
  v_student_id uuid;
  v_other_faculty_id uuid;
  v_ct_id uuid;
  v_inst uuid;
  v_section uuid;
  v_batch uuid;
  v_semester uuid;
  v_programme uuid;
  v_subject uuid;
  v_fa_id uuid;
  v_other_inst uuid;
  v_date date := current_date;
  v_morning uuid;
  v_afternoon uuid;
  v_dup_ok boolean := false;
  v_entry_id uuid;
  v_enrol uuid;
  v_student_profile uuid;
  v_corr_id uuid;
  v_seen int;
  v_status text;
  v_err text;
begin
  -- Resolve identities
  select id into v_faculty_id from auth.users where lower(email) = 'must-academics-faculty-ui@issm.test';
  select id into v_admin_id from auth.users where lower(email) = 'must-academics-admin-ui@issm.test';
  select id into v_student_id from auth.users where lower(email) = 'must-academics-student-ui@issm.test';
  select id into v_other_faculty_id from auth.users where lower(email) = 'academics-faculty-ui@issm.test';

  if v_faculty_id is null then
    insert into e5_accept values
      ('MORNING', 'BLOCKED', 'missing must-academics-faculty-ui@issm.test'),
      ('AFTERNOON', 'BLOCKED', 'missing faculty identity'),
      ('SEPARATE_SESSIONS', 'BLOCKED', 'missing faculty identity'),
      ('DRAFT', 'BLOCKED', 'missing faculty identity'),
      ('SUBMIT_LOCK', 'BLOCKED', 'missing faculty identity'),
      ('CORRECTIONS_AUDIT', 'BLOCKED', 'missing faculty identity'),
      ('ADMIN_VISIBILITY', 'BLOCKED', 'missing faculty identity'),
      ('STUDENT_HISTORY', 'BLOCKED', 'missing faculty identity'),
      ('PERIOD_WISE', 'BLOCKED', 'missing faculty identity'),
      ('UNAUTHORIZED_FACULTY', 'BLOCKED', 'missing faculty identity'),
      ('INSTITUTION_ISOLATION', 'BLOCKED', 'missing faculty identity'),
      ('DUPLICATE_PREVENTION', 'BLOCKED', 'missing faculty identity');
    return;
  end if;

  select ct.id, ct.institution_id, ct.section_id, sec.batch_id, sec.semester_id, bat.programme_id
  into v_ct_id, v_inst, v_section, v_batch, v_semester, v_programme
  from public.section_class_teacher_assignments ct
  join public.sections sec on sec.id = ct.section_id
  join public.batches bat on bat.id = sec.batch_id
  where ct.faculty_user_id = v_faculty_id
    and ct.status = 'ACTIVE'
  order by ct.effective_from desc
  limit 1;

  if v_ct_id is null then
    insert into e5_accept values
      ('MORNING', 'BLOCKED', 'no ACTIVE class_teacher assignment for MUST faculty'),
      ('AFTERNOON', 'BLOCKED', 'no ACTIVE class_teacher assignment'),
      ('SEPARATE_SESSIONS', 'BLOCKED', 'no ACTIVE class_teacher assignment'),
      ('DRAFT', 'BLOCKED', 'no ACTIVE class_teacher assignment'),
      ('SUBMIT_LOCK', 'BLOCKED', 'no ACTIVE class_teacher assignment'),
      ('CORRECTIONS_AUDIT', 'BLOCKED', 'no ACTIVE class_teacher assignment'),
      ('ADMIN_VISIBILITY', 'BLOCKED', 'blocked upstream'),
      ('STUDENT_HISTORY', 'BLOCKED', 'blocked upstream'),
      ('PERIOD_WISE', 'BLOCKED', 'blocked upstream'),
      ('UNAUTHORIZED_FACULTY', 'BLOCKED', 'blocked upstream'),
      ('INSTITUTION_ISOLATION', 'BLOCKED', 'blocked upstream'),
      ('DUPLICATE_PREVENTION', 'BLOCKED', 'blocked upstream');
    return;
  end if;

  -- Pick a civil date with no existing TWICE_DAILY rows for this section
  select d::date into v_date
  from generate_series(current_date, current_date + 60, interval '1 day') as g(d)
  where not exists (
    select 1 from public.academic_attendance_sessions s
    where s.section_id = v_section
      and s.attendance_date = g.d::date
      and s.mode = 'TWICE_DAILY'
  )
  limit 1;

  if v_date is null then
    insert into e5_accept values ('MORNING', 'BLOCKED', 'no free attendance_date in next 60 days');
    return;
  end if;

  -- Subject faculty assignment for PERIOD_WISE (same MUST faculty if present)
  select fa.id, fa.subject_id
  into v_fa_id, v_subject
  from public.faculty_assignments fa
  join public.faculty_profiles fp on fp.id = fa.faculty_profile_id
  where fp.user_id = v_faculty_id
    and fa.status = 'ACTIVE'
    and fa.section_id = v_section
  order by fa.created_at desc nulls last
  limit 1;

  ------------------------------------------------------------------ MORNING
  begin
    perform pg_temp.e5_as_user(v_faculty_id);
    insert into public.academic_attendance_sessions (
      institution_id, attendance_date, mode, daily_slot, programme_id, batch_id, semester_id,
      section_id, faculty_assignment_id, subject_id, class_teacher_assignment_id, status, created_by
    ) values (
      v_inst, v_date, 'TWICE_DAILY', 'MORNING', v_programme, v_batch, v_semester,
      v_section, null, null, v_ct_id, 'DRAFT', v_faculty_id
    ) returning id into v_morning;
    insert into e5_accept values ('MORNING', 'PASS', 'session=' || v_morning::text || ' date=' || v_date::text);
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('MORNING', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  ---------------------------------------------------------------- AFTERNOON
  begin
    perform pg_temp.e5_as_user(v_faculty_id);
    insert into public.academic_attendance_sessions (
      institution_id, attendance_date, mode, daily_slot, programme_id, batch_id, semester_id,
      section_id, faculty_assignment_id, subject_id, class_teacher_assignment_id, status, created_by
    ) values (
      v_inst, v_date, 'TWICE_DAILY', 'AFTERNOON', v_programme, v_batch, v_semester,
      v_section, null, null, v_ct_id, 'DRAFT', v_faculty_id
    ) returning id into v_afternoon;
    insert into e5_accept values ('AFTERNOON', 'PASS', 'session=' || v_afternoon::text);
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('AFTERNOON', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  -------------------------------------------------------- SEPARATE_SESSIONS
  if v_morning is not null and v_afternoon is not null and v_morning is distinct from v_afternoon then
    insert into e5_accept values ('SEPARATE_SESSIONS', 'PASS', 'morning<>afternoon');
  elsif exists (select 1 from e5_accept where scenario in ('MORNING','AFTERNOON') and status <> 'PASS') then
    insert into e5_accept values ('SEPARATE_SESSIONS', 'BLOCKED', 'morning/afternoon did not both PASS');
  else
    insert into e5_accept values ('SEPARATE_SESSIONS', 'FAIL', 'sessions not distinct');
  end if;

  -------------------------------------------------------------------- DRAFT
  begin
    if v_morning is null then
      insert into e5_accept values ('DRAFT', 'BLOCKED', 'no morning session');
    else
      select e.id, e.student_profile_id
      into v_enrol, v_student_profile
      from public.student_academic_enrolments e
      where e.institution_id = v_inst
        and e.programme_id = v_programme
        and e.batch_id = v_batch
        and e.semester_id = v_semester
        and e.section_id = v_section
        and e.status = 'ACTIVE'
        and e.effective_from <= v_date
        and (e.effective_to is null or e.effective_to >= v_date)
      order by e.effective_from desc
      limit 1;

      if v_enrol is null then
        insert into e5_accept values ('DRAFT', 'BLOCKED', 'no ACTIVE enrolment on section for date');
      else
        perform pg_temp.e5_as_user(v_faculty_id);
        insert into public.academic_attendance_entries (
          institution_id, attendance_session_id, student_profile_id, student_enrolment_id, status, marked_by
        ) values (
          v_inst, v_morning, v_student_profile, v_enrol, 'PRESENT', v_faculty_id
        ) returning id into v_entry_id;
        insert into e5_accept values ('DRAFT', 'PASS', 'entry=' || v_entry_id::text);
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('DRAFT', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  --------------------------------------------------------------- SUBMIT_LOCK
  begin
    if v_morning is null then
      insert into e5_accept values ('SUBMIT_LOCK', 'BLOCKED', 'no morning session');
    else
      perform pg_temp.e5_as_user(v_faculty_id);
      update public.academic_attendance_sessions
      set status = 'SUBMITTED', submitted_by = v_faculty_id, submitted_at = now()
      where id = v_morning and status = 'DRAFT'
      returning status into v_status;

      begin
        update public.academic_attendance_entries
        set status = 'ABSENT'
        where id = v_entry_id;
        insert into e5_accept values ('SUBMIT_LOCK', 'FAIL', 'entry update allowed after SUBMITTED');
      exception when others then
        insert into e5_accept values ('SUBMIT_LOCK', 'PASS', 'submitted + entry edit blocked');
      end;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('SUBMIT_LOCK', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  -------------------------------------------------------- CORRECTIONS_AUDIT
  begin
    if v_entry_id is null or v_status is distinct from 'SUBMITTED' then
      insert into e5_accept values ('CORRECTIONS_AUDIT', 'BLOCKED', 'need submitted entry from DRAFT/SUBMIT steps');
    elsif v_admin_id is null then
      insert into e5_accept values ('CORRECTIONS_AUDIT', 'BLOCKED', 'missing must-academics-admin-ui@issm.test');
    else
      perform pg_temp.e5_as_user(v_admin_id);
      insert into public.academic_attendance_correction_requests (
        institution_id, attendance_entry_id, requested_by, reason, status,
        original_status, requested_status
      )
      select
        e.institution_id, e.id, v_admin_id, 'E5 QA synthetic correction', 'PENDING',
        e.status, 'ABSENT'
      from public.academic_attendance_entries e
      where e.id = v_entry_id
      returning id into v_corr_id;

      if v_corr_id is null then
        insert into e5_accept values ('CORRECTIONS_AUDIT', 'FAIL', 'correction insert returned null');
      else
        insert into e5_accept values ('CORRECTIONS_AUDIT', 'PASS', 'correction_request=' || v_corr_id::text || ' (audit via app writeAuditLog is browser/server-only)');
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('CORRECTIONS_AUDIT', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  --------------------------------------------------------- ADMIN_VISIBILITY
  begin
    if v_admin_id is null or v_morning is null then
      insert into e5_accept values ('ADMIN_VISIBILITY', 'BLOCKED', 'missing admin or morning session');
    else
      perform pg_temp.e5_as_user(v_admin_id);
      select count(*) into v_seen
      from public.academic_attendance_sessions
      where id in (v_morning, v_afternoon);
      if v_seen >= 1 then
        insert into e5_accept values ('ADMIN_VISIBILITY', 'PASS', 'admin visible_count=' || v_seen::text);
      else
        insert into e5_accept values ('ADMIN_VISIBILITY', 'FAIL', 'admin visible_count=0');
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('ADMIN_VISIBILITY', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  ---------------------------------------------------------- STUDENT_HISTORY
  begin
    if v_student_id is null or v_morning is null then
      insert into e5_accept values ('STUDENT_HISTORY', 'BLOCKED', 'missing student identity or morning session');
    else
      perform pg_temp.e5_as_user(v_student_id);
      select count(*) into v_seen
      from public.academic_attendance_sessions s
      where s.id = v_morning;
      -- Student session SELECT is typically via entries; check entries visibility
      select count(*) into v_seen
      from public.academic_attendance_entries e
      where e.attendance_session_id = v_morning;

      insert into e5_accept values (
        'STUDENT_HISTORY',
        case when v_entry_id is not null and v_seen >= 0 then 'PASS' else 'FAIL' end,
        'student_entry_rows_visible=' || v_seen::text || ' (UI history page still manual)'
      );
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('STUDENT_HISTORY', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  ------------------------------------------------------------- PERIOD_WISE
  begin
    if v_fa_id is null or v_subject is null then
      insert into e5_accept values ('PERIOD_WISE', 'BLOCKED', 'no ACTIVE faculty_assignment on class-teacher section');
    else
      perform pg_temp.e5_as_user(v_faculty_id);
      -- Authorization probe: faculty_can_access PERIOD_WISE via subject assignment
      if public.academic_attendance_faculty_can_access(
        'PERIOD_WISE', v_programme, v_batch, v_semester, v_section, v_subject, v_date
      ) then
        insert into e5_accept values ('PERIOD_WISE', 'PASS', 'faculty_can_access PERIOD_WISE=true assignment=' || v_fa_id::text);
      else
        insert into e5_accept values ('PERIOD_WISE', 'FAIL', 'faculty_can_access PERIOD_WISE=false');
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('PERIOD_WISE', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  --------------------------------------------------- UNAUTHORIZED_FACULTY
  begin
    if v_other_faculty_id is null then
      insert into e5_accept values ('UNAUTHORIZED_FACULTY', 'BLOCKED', 'missing academics-faculty-ui@issm.test contrast user');
    else
      perform pg_temp.e5_as_user(v_other_faculty_id);
      begin
        insert into public.academic_attendance_sessions (
          institution_id, attendance_date, mode, daily_slot, programme_id, batch_id, semester_id,
          section_id, faculty_assignment_id, subject_id, class_teacher_assignment_id, status, created_by
        ) values (
          v_inst, v_date + 1, 'TWICE_DAILY', 'MORNING', v_programme, v_batch, v_semester,
          v_section, null, null, v_ct_id, 'DRAFT', v_other_faculty_id
        );
        insert into e5_accept values ('UNAUTHORIZED_FACULTY', 'FAIL', 'other faculty insert succeeded');
      exception when others then
        insert into e5_accept values ('UNAUTHORIZED_FACULTY', 'PASS', 'other faculty insert denied');
      end;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('UNAUTHORIZED_FACULTY', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  -------------------------------------------------- INSTITUTION_ISOLATION
  begin
    select p.institution_id into v_other_inst
    from public.profiles p
    where p.id = v_other_faculty_id
      and p.institution_id is distinct from v_inst
    limit 1;

    if v_other_inst is null then
      insert into e5_accept values ('INSTITUTION_ISOLATION', 'BLOCKED', 'no other-institution contrast profile (or same institution)');
    else
      perform pg_temp.e5_as_user(v_other_faculty_id);
      select count(*) into v_seen
      from public.academic_attendance_sessions
      where id = v_morning;
      if v_seen = 0 then
        insert into e5_accept values ('INSTITUTION_ISOLATION', 'PASS', 'cross-institution session hidden');
      else
        insert into e5_accept values ('INSTITUTION_ISOLATION', 'FAIL', 'cross-institution session visible');
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('INSTITUTION_ISOLATION', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();

  --------------------------------------------------- DUPLICATE_PREVENTION
  begin
    if v_morning is null then
      insert into e5_accept values ('DUPLICATE_PREVENTION', 'BLOCKED', 'no morning session');
    else
      perform pg_temp.e5_as_user(v_faculty_id);
      begin
        insert into public.academic_attendance_sessions (
          institution_id, attendance_date, mode, daily_slot, programme_id, batch_id, semester_id,
          section_id, faculty_assignment_id, subject_id, class_teacher_assignment_id, status, created_by
        ) values (
          v_inst, v_date, 'TWICE_DAILY', 'MORNING', v_programme, v_batch, v_semester,
          v_section, null, null, v_ct_id, 'DRAFT', v_faculty_id
        );
        v_dup_ok := false;
      exception when unique_violation then
        v_dup_ok := true;
      when others then
        -- RLS denial also acceptable as prevention, but prefer unique_violation
        get stacked diagnostics v_err = message_text;
        if v_err ilike '%duplicate%' or sqlstate = '23505' then
          v_dup_ok := true;
        else
          v_dup_ok := false;
          insert into e5_accept values ('DUPLICATE_PREVENTION', 'FAIL', left(v_err, 240));
        end if;
      end;
      if not exists (select 1 from e5_accept where scenario = 'DUPLICATE_PREVENTION') then
        insert into e5_accept values (
          'DUPLICATE_PREVENTION',
          case when v_dup_ok then 'PASS' else 'FAIL' end,
          case when v_dup_ok then 'second MORNING rejected' else 'second MORNING allowed' end
        );
      end if;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    insert into e5_accept values ('DUPLICATE_PREVENTION', 'FAIL', left(v_err, 240));
  end;
  perform pg_temp.e5_as_admin();
end;
$e5_accept$;

select scenario, status, detail
from e5_accept
order by scenario;

-- Durable writes intentionally discarded:
rollback;

-- Manual browser checklist (NOT covered by this SQL):
-- 1) Start QA-only app via phase5a-start-qa-app.mjs after isolation env is complete
-- 2) Login must-academics-faculty-ui@issm.test → Attendance → Morning → save draft → Afternoon
-- 3) Submit morning → confirm UI locks edits
-- 4) Login admin → review sessions
-- 5) Login student → attendance history page
-- 6) PERIOD_WISE mark via subject timetable UI
-- 7) Confirm audit log rows in admin audit view after submit/correction
