-- BLOCK 2 — Read-only verification (Production: ulfpefapjpglqrqbmgxp)
-- Run AFTER BLOCK 1. Expect ready_for_ledger = true.
-- Confirms campus-wise Academic Setup delete: shared masters are hidden per campus,
-- not globally soft-deleted.

select
  (
    to_regclass('public.academic_setup_campus_removals') is not null
    and to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,uuid,text)') is not null
    and to_regprocedure('public.restore_academic_setup_record(text,uuid,uuid)') is not null
    and to_regprocedure('public.soft_delete_academic_setup_record(text,uuid,text)') is null
    and to_regprocedure('public.restore_academic_setup_record(text,uuid)') is null
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      ilike '%hide_academic_setup_master_for_campus%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      ilike '%assert_academic_setup_target_campus%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      ilike '%SETUP_DELETE_HAS_ENROLMENTS%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      ilike '%operational_row_campus_visible%'
    and pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      not ilike '%update public.programmes%'
    and pg_get_functiondef('public.restore_academic_setup_record(text,uuid,uuid)'::regprocedure)
      ilike '%academic_setup_campus_removals%'
    and pg_get_functiondef('public.restore_academic_setup_record(text,uuid,uuid)'::regprocedure)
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
          'academic_houses',
          'academic_setup_campus_removals'
        )
    )
  ) as ready_for_ledger,
  (
    to_regclass('public.academic_setup_campus_removals') is not null
  )::int as campus_hide_table_present,
  (
    pg_get_functiondef('public.soft_delete_academic_setup_record(text,uuid,uuid,text)'::regprocedure)
      ilike '%p_campus_id%'
  )::int as selected_campus_required,
  (
    select count(*)::int
    from public.programmes
    where deleted_at is not null
  ) as globally_deleted_programmes_remaining;
