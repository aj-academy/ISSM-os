-- Patch only the reviewed expressions in the previously deployed chunk routine.
-- CREATE OR REPLACE retains its signature, owner and service-role-only ACL.
do $migration$
declare
  definition text := pg_get_functiondef(
    'public.admissions_bulk_import_process_valid_chunk(uuid,uuid,integer)'::regprocedure
  );
  old_summary constant text := $sql$enquiry_summary = nullif(btrim(coalesce(t.normalized ->> 'enquirySummary', '')), '');$sql$;
  old_email constant text := $sql$email_normalized = nullif(lower(btrim(coalesce(t.email, ''))), '');$sql$;
  old_outcome constant text := 'where true;';
  temp_name text;
begin
  if array_length(string_to_array(definition, old_summary), 1) <> 2
     or array_length(string_to_array(definition, old_email), 1) <> 2
     or array_length(string_to_array(definition, old_outcome), 1) <> 2 then
    raise exception 'Unexpected bulk import function definition. Verify production migration history.';
  end if;

  -- row_id is the primary key of the current transaction's bounded staging chunk.
  definition := replace(definition, old_summary, rtrim(old_summary, ';') || E'\n  where t.row_id is not null;');
  definition := replace(definition, old_email, rtrim(old_email, ';') || E'\n  where t.row_id is not null;');
  definition := replace(definition, old_outcome, 'where t.row_id is not null;');

  foreach temp_name in array array['tmp_import_chunk','tmp_open_leads_by_mobile',
                                   'tmp_open_leads_by_email','tmp_open_leads_by_external'] loop
    definition := replace(definition, 'drop table if exists ' || temp_name || ';',
      'drop table if exists pg_temp.' || temp_name || ';');
  end loop;

  execute definition;
end
$migration$;
