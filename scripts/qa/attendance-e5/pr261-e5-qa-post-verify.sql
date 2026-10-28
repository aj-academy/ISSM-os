-- =============================================================================
-- PR #261 QA-ONLY read-only post-install verification
-- Target: wfjfqrhrvfxhtehipnwv
-- Forbidden: ulfpefapjpglqrqbmgxp
-- Run AFTER successful pr261-e5-qa-install.sql commit.
-- No DDL. No ledger writes.
-- =============================================================================

select
  (select name from supabase_migrations.schema_migrations where version = '20261026120000') as e5_name,
  (select cardinality(statements) from supabase_migrations.schema_migrations where version = '20261026120000') as e5_statements_card,
  (select encode(extensions.digest(convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex')
     from supabase_migrations.schema_migrations where version = '20261026120000') as e5_body_sha,
  '77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce' as expected_sha,
  (
    select encode(extensions.digest(convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex')
    from supabase_migrations.schema_migrations where version = '20261026120000'
  ) = '77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce' as e5_body_sha_match;

select version, name
from supabase_migrations.schema_migrations
where version in ('20261025120000', '20261026120000', '20261030170000', '20261030190000')
order by version;

select
  exists(
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'academic_attendance_sessions'
      and column_name = 'class_teacher_assignment_id'
  ) as e5_column,
  exists(
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'academic_attendance_sessions'
      and c.conname = 'academic_attendance_sessions_class_teacher_mode_check'
  ) as e5_mode_check,
  to_regprocedure('public.academic_attendance_sessions_protect_identity()') is not null as protect_fn,
  exists(
    select 1 from pg_trigger tr
    join pg_class t on t.oid = tr.tgrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public' and t.relname = 'academic_attendance_sessions'
      and tr.tgname = 'academic_attendance_sessions_protect_identity' and not tr.tgisinternal
  ) as protect_trigger,
  to_regprocedure('public.faculty_is_active_class_teacher_for_section(uuid,uuid,uuid,uuid,date)') is not null as fn_active_ct,
  to_regprocedure('public.faculty_is_current_class_teacher(uuid,uuid,uuid,uuid)') is not null as fn_current_ct,
  to_regprocedure('public.academic_attendance_faculty_can_access(text,uuid,uuid,uuid,uuid,uuid,date)') is not null as fn_access,
  to_regprocedure('public.list_academic_attendance_session_roster(uuid)') is not null as fn_roster,
  to_regprocedure('public.academic_attendance_session_faculty_assigned(uuid)') is not null as fn_session_assigned,
  to_regprocedure('public.academic_attendance_can_mark_draft_session(uuid)') is not null as fn_mark_draft;

select policyname, tablename
from pg_policies
where schemaname = 'public'
  and policyname in (
    'academic_attendance_sessions_select_faculty',
    'academic_attendance_sessions_insert_faculty',
    'academic_attendance_sessions_update_faculty',
    'academic_attendance_college_leave_select_faculty',
    'student_academic_enrolments_select_class_teacher',
    'student_profiles_select_class_teacher'
  )
order by tablename, policyname;

-- Expect: e5_body_sha_match true; all object flags true; 6 policies listed.
