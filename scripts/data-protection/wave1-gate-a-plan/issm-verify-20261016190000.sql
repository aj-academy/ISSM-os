
\set ON_ERROR_STOP on
select 'version_20261016190000=' || (select count(*)::text from supabase_migrations.schema_migrations where version = '20261016190000');
select 'history_count=' || count(*)::text from supabase_migrations.schema_migrations;
select 'version_20261016190000_sha_ok=' || (
  select encode(extensions.digest(convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex') = '81ec5377ebe4550c63b98a3031c6d1b0c53708cca672ab48f662c94bebb28c14'
  from supabase_migrations.schema_migrations where version = '20261016190000'
);
select 'document_recovery_exists=' || (to_regclass('public.data_protection_document_recovery') is not null);
select 'quarantined_at_exists=' || exists(
  select 1 from information_schema.columns
  where table_schema='public' and table_name='admission_application_documents' and column_name='quarantined_at'
);
select 'status=VERIFY_20261016190000_OK';
