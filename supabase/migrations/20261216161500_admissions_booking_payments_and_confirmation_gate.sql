-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 6: Destination Campus
-- Resolution Compatibility Fix)
--
-- Note: Booking payment tables, verification permissions, and financial
-- transaction gates were intentionally removed from this release (ISSM-OS is
-- not a payment management system). External booking acknowledgement and the
-- updated confirmation gate are applied in 20261216170000.
--
-- This migration retains only the pre-existing PostgreSQL min(uuid) bug fix in
-- admissions_resolve_destination_campus (cast to text before min(), then back
-- to uuid) so Academics handover campus resolution succeeds reliably.
-- =============================================================================

create or replace function public.admissions_resolve_destination_campus(
  p_institution_id uuid,
  p_offering_id uuid,
  p_awarding_university_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_campus uuid;
  v_count integer;
begin
  if p_institution_id is null
     or p_offering_id is null
     or p_awarding_university_id is null then
    return null;
  end if;

  select count(distinct mapping.campus_id)::int, (min(mapping.campus_id::text))::uuid
    into v_count, v_campus
  from public.admission_offering_academic_mappings mapping
  where mapping.institution_id = p_institution_id
    and mapping.admission_program_offering_id = p_offering_id
    and mapping.awarding_university_id = p_awarding_university_id
    and mapping.status = 'ACTIVE'
    and mapping.campus_id is not null;

  if v_count = 1 then
    return v_campus;
  end if;
  return null;
end;
$$;

revoke all on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.admissions_resolve_destination_campus(uuid, uuid, uuid)
  to authenticated;
