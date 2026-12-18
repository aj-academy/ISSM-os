-- BLOCK 2 — Single-result read-only verification (Production: ulfpefapjpglqrqbmgxp)
-- Run AFTER BLOCK 1 succeeds. Expect ready_for_ledger = true.

select
  (
    exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'delete_academic_setup_record'
        and pg_get_function_identity_arguments(p.oid) = 'text, uuid'
    )
    and exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'protect_academic_house'
    )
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
    and has_function_privilege('authenticated', 'public.delete_academic_setup_record(text, uuid)', 'EXECUTE')
  ) as ready_for_ledger,
  (
    select count(*)::int
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'delete_academic_setup_record'
  ) as delete_rpc_count,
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
