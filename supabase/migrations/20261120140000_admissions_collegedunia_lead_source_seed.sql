-- Seed COLLEGEDUNIA as an institution lead-source catalogue entry (PARTNER).
-- Additive / non-destructive. Does not enable integrations or touch lead rows.
-- Apply only after explicit QA/Production migration approval (not executed by this PR phase).

insert into public.admission_lead_sources (
  institution_id, code, name, category, is_active, is_system
)
select
  i.id,
  'COLLEGEDUNIA',
  'Collegedunia',
  'PARTNER',
  true,
  true
from public.institutions i
where (
  exists (
    select 1 from public.user_module_access uma
    where uma.institution_id = i.id
      and uma.module = 'ADMISSIONS'
      and uma.status = 'ACTIVE'
  )
  or exists (
    select 1 from public.admission_leads l
    where l.institution_id = i.id
  )
)
  and not exists (
    select 1 from public.admission_lead_sources existing
    where existing.institution_id = i.id
      and lower(btrim(existing.code)) = lower('COLLEGEDUNIA')
  );
