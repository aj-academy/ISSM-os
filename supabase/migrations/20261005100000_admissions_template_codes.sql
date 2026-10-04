-- Stable template codes so services can resolve default admissions templates
-- (e.g. INTERVIEW_INVITATION_STUDENT) without matching on editable names.
-- Existing templates keep code = null; codes are unique per institution.

alter table public.admission_communication_templates
  add column if not exists code text;

alter table public.admission_communication_templates
  drop constraint if exists admission_communication_templates_code_format;

alter table public.admission_communication_templates
  add constraint admission_communication_templates_code_format check (
    code is null or code ~ '^[A-Z][A-Z0-9_]{2,63}$'
  );

create unique index if not exists admission_communication_templates_inst_code_uidx
  on public.admission_communication_templates (institution_id, code)
  where code is not null;

comment on column public.admission_communication_templates.code is
  'Optional stable code for system default templates (see ensureDefaultAdmissionsTemplates).';
