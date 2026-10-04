-- Allow self-apply to link a lead to applicant/application without forcing CONVERTED.
-- Staff conversion (status=CONVERTED + converted_at) remains authoritative for conversion.

alter table public.admission_leads
  drop constraint if exists admission_leads_converted_consistency_check;

alter table public.admission_leads
  add constraint admission_leads_converted_consistency_check check (
    (
      status = 'CONVERTED'
      and converted_applicant_id is not null
      and converted_application_id is not null
      and converted_at is not null
    )
    or (
      status is distinct from 'CONVERTED'
      and (
        (
          converted_applicant_id is null
          and converted_application_id is null
          and converted_at is null
        )
        or (
          converted_applicant_id is not null
          and converted_application_id is not null
          and converted_at is null
        )
      )
    )
  );

comment on constraint admission_leads_converted_consistency_check on public.admission_leads is
  'CONVERTED requires full conversion stamps. Self-apply may link applicant/application while lead status stays open (converted_at null).';
