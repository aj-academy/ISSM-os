-- BLOCK 2 — Single-result read-only verification (Production: ulfpefapjpglqrqbmgxp)
-- Run AFTER BLOCK 1 succeeds. Expect ready_for_ledger = true.

select
  (
    to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,text)') is not null
    and to_regprocedure('public.restore_academic_setup_record(text,uuid)') is not null
    and to_regprocedure('public.current_app_user_can_manage_institution_academic_masters()') is not null
    and to_regprocedure('public.protect_academic_house()') is not null
    and to_regprocedure('public.delete_academic_setup_record(text,uuid)') is null
    and exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'programmes'
        and policyname = 'programmes_write_academic_admin'
    )
    and exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'batches'
        and policyname = 'batches_write_academic_admin_campus'
    )
    and exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'sections'
        and policyname = 'sections_write_academic_admin_campus'
    )
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'programmes'
        and column_name = 'deleted_at'
    )
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'academic_houses'
        and column_name = 'deleted_at'
    )
    and not exists (
      select 1
      from information_schema.role_table_grants g
      where g.table_schema = 'public'
        and g.grantee = 'authenticated'
        and g.privilege_type = 'DELETE'
        and g.table_name in (
          'programmes',
          'academic_years',
          'batches',
          'semesters',
          'sections',
          'subjects',
          'specializations',
          'academic_houses'
        )
    )
    and has_function_privilege(
      'authenticated',
      to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,text)'),
      'EXECUTE'
    )
    and has_function_privilege(
      'authenticated',
      to_regprocedure('public.restore_academic_setup_record(text,uuid)'),
      'EXECUTE'
    )
  ) as ready_for_ledger,
  (to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,text)') is not null)::int as soft_delete_rpc_present,
  (to_regprocedure('public.restore_academic_setup_record(text,uuid)') is not null)::int as restore_rpc_present,
  (to_regprocedure('public.current_app_user_can_manage_institution_academic_masters()') is not null)::int as institution_scope_gate_present,
  (to_regprocedure('public.delete_academic_setup_record(text,uuid)') is null)::int as permanent_delete_rpc_absent,
  (
    select count(*)::int
    from pg_policies
    where schemaname = 'public'
      and policyname in (
        'programmes_write_academic_admin',
        'academic_years_write_academic_admin',
        'semesters_write_academic_admin',
        'subjects_write_academic_admin',
        'specializations_write_academic_admin',
        'batches_write_academic_admin_campus',
        'sections_write_academic_admin_campus'
      )
  ) as academics_admin_write_policy_count;
