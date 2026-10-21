
\set ON_ERROR_STOP on
select 'database=' || current_database();
select 'db_user=' || current_user;
select 'user_is_postgres=' || (current_user = 'postgres.ulfpefapjpglqrqbmgxp' or current_user = 'postgres');
select 'applied_count=' || count(*)::text from supabase_migrations.schema_migrations;
select 'history_fp=' || (select encode(extensions.digest(convert_to(coalesce(string_agg(
  version || chr(1) || coalesce(name, '') || chr(1) || coalesce(created_by, '') || chr(1) ||
  coalesce(idempotency_key, '') || chr(1) ||
  coalesce(encode(extensions.digest(convert_to(replace(coalesce(statements[1], ''), E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex'), '') || chr(1) ||
  coalesce(cardinality(statements)::text, '') || chr(1) ||
  coalesce(cardinality(rollback)::text, '')
, chr(10) order by version), ''), 'UTF8'), 'sha256'), 'hex')
from supabase_migrations.schema_migrations);
select 'gate_a_present=' || exists(select 1 from supabase_migrations.schema_migrations where version = '20261016190000');
select 'expect_count=158';
select 'expect_fp=c93619501bf0c2cb5b0545e611043ae951a0a2d10119f0dc75988ce96a631608';
select 'fp_match=' || ((select encode(extensions.digest(convert_to(coalesce(string_agg(
  version || chr(1) || coalesce(name, '') || chr(1) || coalesce(created_by, '') || chr(1) ||
  coalesce(idempotency_key, '') || chr(1) ||
  coalesce(encode(extensions.digest(convert_to(replace(coalesce(statements[1], ''), E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex'), '') || chr(1) ||
  coalesce(cardinality(statements)::text, '') || chr(1) ||
  coalesce(cardinality(rollback)::text, '')
, chr(10) order by version), ''), 'UTF8'), 'sha256'), 'hex')
from supabase_migrations.schema_migrations) = 'c93619501bf0c2cb5b0545e611043ae951a0a2d10119f0dc75988ce96a631608');
select 'count_match=' || (count(*) = 158) from supabase_migrations.schema_migrations;
select 'status=PREFLIGHT_OK';
