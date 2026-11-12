-- Placement companies: additive office address for HR coordination.
-- Non-destructive. Existing companies remain valid with null address.
--
-- Apply manually after review. Do not run against Production without approval.

alter table public.placement_companies
  add column if not exists company_address text;

comment on column public.placement_companies.company_address is
  'Optional company office / HQ address for placement coordination. Nullable for backward compatibility.';

alter table public.placement_companies
  drop constraint if exists placement_companies_company_address_len;

alter table public.placement_companies
  add constraint placement_companies_company_address_len
  check (company_address is null or char_length(company_address) <= 500);
