-- Stamp optional college_name / college_degree onto leads created by bulk import.
-- The set-based chunk processor does not yet insert these columns; app + this helper
-- fill them from normalized_payload after ACCEPTED rows exist.
-- Rollback:
--   drop function if exists public.admissions_bulk_import_stamp_college_fields(uuid, uuid);

create or replace function public.admissions_bulk_import_stamp_college_fields(
  p_batch_id uuid,
  p_institution_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer := 0;
begin
  if p_batch_id is null or p_institution_id is null then
    raise exception 'batch and institution are required';
  end if;

  update public.admission_leads l
  set
    college_name = coalesce(
      nullif(btrim(coalesce(r.normalized_payload ->> 'collegeName', '')), ''),
      l.college_name
    ),
    college_degree = coalesce(
      nullif(btrim(coalesce(r.normalized_payload ->> 'collegeDegree', '')), ''),
      l.college_degree
    ),
    updated_at = timezone('utc', now())
  from public.admission_lead_import_rows r
  where r.batch_id = p_batch_id
    and r.institution_id = p_institution_id
    and r.status = 'ACCEPTED'
    and r.created_lead_id = l.id
    and l.institution_id = p_institution_id
    and l.deleted_at is null
    and (
      nullif(btrim(coalesce(r.normalized_payload ->> 'collegeName', '')), '') is not null
      or nullif(btrim(coalesce(r.normalized_payload ->> 'collegeDegree', '')), '') is not null
    );

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.admissions_bulk_import_stamp_college_fields(uuid, uuid)
  from public;
grant execute on function public.admissions_bulk_import_stamp_college_fields(uuid, uuid)
  to service_role;

comment on function public.admissions_bulk_import_stamp_college_fields(uuid, uuid) is
  'Fills college_name/college_degree on ACCEPTED import leads from normalized_payload.';
