-- READ-ONLY Production verification for JACOB before capability grant.
-- Target project: ulfpefapjpglqrqbmgxp
-- Safe: SELECT only. Does not modify role, password, membership, or leads.

-- 1) Immutable identity
select
  u.id,
  u.email,
  u.status,
  u.institution_id,
  u.data_class,
  i.code as institution_code,
  i.name as institution_name
from public.users u
left join public.institutions i on i.id = u.institution_id
where u.id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
   or lower(u.email) = lower('jackrio0118@gmail.com');

-- 2) Active Admissions membership (expect COUNSELLOR / ACTIVE)
select
  m.id,
  m.user_id,
  m.institution_id,
  m.role_code,
  m.status,
  m.updated_at
from public.admissions_staff_memberships m
where m.user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
order by m.updated_at desc;

-- 3) Lead portfolio count (assigned, not deleted)
select count(*)::bigint as assigned_open_leads
from public.admission_leads l
where l.assigned_to_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and l.deleted_at is null;

-- 4) Current bulk_lead_import capability (expect 0 rows or allowed=false before grant)
select
  o.capability,
  o.allowed,
  o.updated_at,
  o.updated_by
from public.admission_staff_capability_overrides o
where o.staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and o.capability = 'bulk_lead_import';

-- 5) Confirm not Lead Ops by membership role alone
select
  exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
      and m.status = 'ACTIVE'
      and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
  ) as is_membership_lead_ops;
