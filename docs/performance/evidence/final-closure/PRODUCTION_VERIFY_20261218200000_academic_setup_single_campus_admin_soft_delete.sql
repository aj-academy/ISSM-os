-- BLOCK 2 — Read-only verification (Production: ulfpefapjpglqrqbmgxp)
-- Run AFTER BLOCK 1. Expect ready_for_ledger = true.

select
  (
    to_regprocedure('public.current_app_user_can_manage_institution_academic_masters()') is not null
    and to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,text)') is not null
    and to_regprocedure('public.restore_academic_setup_record(text,uuid)') is not null
    and pg_get_functiondef('public.current_app_user_can_manage_institution_academic_masters()'::regprocedure)
      not ilike '%current_app_user_has_campus_access%'
    and pg_get_functiondef('public.current_app_user_can_manage_institution_academic_masters()'::regprocedure)
      ilike '%is_academic_admin%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,text)'::regprocedure)
      ilike '%operational_row_campus_visible%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,text)'::regprocedure)
      ilike '%SETUP_DELETE_HAS_ENROLMENTS%'
    and pg_get_functiondef('public.restore_academic_setup_record(text,uuid)'::regprocedure)
      ilike '%SETUP_RESTORE_CAMPUS_FORBIDDEN%'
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
  ) as ready_for_ledger,
  (
    pg_get_functiondef('public.current_app_user_can_manage_institution_academic_masters()'::regprocedure)
      not ilike '%current_app_user_has_campus_access%'
  )::int as single_campus_admin_allowed,
  (
    pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,text)'::regprocedure)
      ilike '%operational_row_campus_visible%'
  )::int as campus_scope_retained;
