-- Prior-college fields for staff manual lead create (nullable; no backfill).
-- Rollback:
--   alter table public.admission_leads drop column if exists college_degree;
--   alter table public.admission_leads drop column if exists college_name;

alter table public.admission_leads
  add column if not exists college_name text;

alter table public.admission_leads
  add column if not exists college_degree text;

comment on column public.admission_leads.college_name is
  'Prior / feeder college name captured at staff lead create (optional).';

comment on column public.admission_leads.college_degree is
  'Prior college degree / qualification captured at staff lead create (optional).';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_leads_college_name_len_chk'
      and conrelid = 'public.admission_leads'::regclass
  ) then
    alter table public.admission_leads
      add constraint admission_leads_college_name_len_chk
      check (college_name is null or char_length(btrim(college_name)) between 1 and 160);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_leads_college_degree_len_chk'
      and conrelid = 'public.admission_leads'::regclass
  ) then
    alter table public.admission_leads
      add constraint admission_leads_college_degree_len_chk
      check (college_degree is null or char_length(btrim(college_degree)) between 1 and 80);
  end if;
end $$;
