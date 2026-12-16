-- Security hardening: explicitly revoke anon and authenticated EXECUTE grants
-- on public.admissions_bulk_import_stamp_college_fields(uuid, uuid).
-- On Supabase Production, default schema privileges grant EXECUTE to anon and
-- authenticated even after REVOKE ALL ... FROM public.
--
-- Rollback / forward-recovery: re-run idempotently (no data or schema drop).

REVOKE ALL ON FUNCTION public.admissions_bulk_import_stamp_college_fields(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admissions_bulk_import_stamp_college_fields(uuid, uuid)
  TO service_role;
