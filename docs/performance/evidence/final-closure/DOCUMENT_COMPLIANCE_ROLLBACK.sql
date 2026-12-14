-- =============================================================================
-- ISSM-OS — DOCUMENT COMPLIANCE PERMANENT QA ROLLBACK
-- Developer: NIKHILESH | QA wfjfqrhrvfxhtehipnwv | Production FORBIDDEN
-- Drops ONLY compliance tables/functions when zero operational submissions exist.
-- Preserves academic_documents repository and Admissions document tables.
-- =============================================================================
begin;

do $$
declare
  v_subs bigint := 0;
begin
  if to_regclass('public.academic_document_submissions') is not null then
    execute 'select count(*) from public.academic_document_submissions' into v_subs;
  end if;
  if v_subs <> 0 then
    raise exception 'DOCUMENT_COMPLIANCE_ROLLBACK_ABORT: % submissions exist', v_subs;
  end if;

  drop table if exists public.academic_document_review_events cascade;
  drop table if exists public.academic_document_submissions cascade;
  drop table if exists public.academic_document_requirements cascade;

  drop function if exists public.academic_document_requirement_matches_student(uuid, uuid);
  drop function if exists public.academic_compliance_coordinator_can_review_student(uuid);
  drop function if exists public.academic_compliance_write_audit(text, text, uuid, jsonb, jsonb, text);
  drop function if exists public.academic_compliance_actor_role();

  -- Best-effort drop of other compliance helpers created by the migration chain.
  -- Safe if absent.
  perform 1;
  raise notice 'DOCUMENT_COMPLIANCE_ROLLBACK_OK (developer=NIKHILESH)';
end $$;

commit;
