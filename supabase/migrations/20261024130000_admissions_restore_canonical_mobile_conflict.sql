-- Restore must use the same mobile identity as intake.
-- The digits-only column keeps a 91 country prefix. mobile_canonical strips it.
-- Comparing the prefix form let restore succeed after intake had already
-- created an active lead for the same national number.

create or replace function public.data_protection_lead_restore_code(p_lead_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_before text;
begin
  select * into v_lead
  from public.admission_leads
  where id = p_lead_id;
  if not found then
    return 'NOT_FOUND';
  end if;

  if v_lead.deleted_at is null then
    return 'ALREADY_RESTORED';
  end if;

  select a.status_before into v_before
  from public.admission_deleted_leads a
  where a.lead_id = p_lead_id;

  if v_lead.status = 'CONVERTED'
     or v_lead.converted_application_id is not null
     or v_lead.converted_applicant_id is not null
     or v_before = 'CONVERTED' then
    return 'DEPENDENCY_CONFLICT';
  end if;

  if exists (
    select 1
    from public.admission_leads other
    where other.institution_id = v_lead.institution_id
      and other.id <> v_lead.id
      and other.deleted_at is null
      and (
        (
          nullif(v_lead.mobile_canonical, '') is not null
          and other.mobile_canonical = v_lead.mobile_canonical
        )
        or (
          v_lead.email_normalized is not null
          and other.email_normalized = v_lead.email_normalized
        )
        or (
          v_lead.external_provider is not null
          and v_lead.external_lead_id is not null
          and other.external_provider is not distinct from v_lead.external_provider
          and other.external_lead_id is not distinct from v_lead.external_lead_id
        )
      )
  ) then
    return 'DUPLICATE_CONFLICT';
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_lead_restore_code(uuid)
  from public, anon, authenticated;

comment on function public.data_protection_lead_restore_code(uuid) is
  'Restore eligibility. Mobile conflicts use mobile_canonical, the same identity as admissions intake. Email uses email_normalized. External id matches ignore archived rows via deleted_at is null.';
