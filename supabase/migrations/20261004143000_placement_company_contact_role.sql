-- Contact role on the Placement company record.
-- Additive. Does not change company codes, status, or existing contact values.

alter table public.placement_companies
  add column if not exists contact_person_role text;

comment on column public.placement_companies.contact_person_role is
  'Placement/Admin-private contact role. Must not be exposed to students.';
