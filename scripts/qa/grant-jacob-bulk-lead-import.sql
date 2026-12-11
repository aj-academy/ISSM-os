-- AUTHORIZATION GATE — do not run against Production without explicit approval.
-- Target: JACOB (jackrio0118@gmail.com / 68672c34-7537-4b3a-9ac5-ef727f6832eb)
-- Grants revocable bulk_lead_import only. Does not change role or Lead Ops.
--
-- Before:
--   select capability, allowed
--   from public.admission_staff_capability_overrides
--   where staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
--     and capability = 'bulk_lead_import';
--
-- After (expect allowed=true):
--   same select as above
--
-- Rollback:
--   update public.admission_staff_capability_overrides
--   set allowed = false, updated_by = '<acting-admin-uuid>', updated_at = now()
--   where staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
--     and capability = 'bulk_lead_import';

insert into public.admission_staff_capability_overrides (
  institution_id,
  staff_user_id,
  capability,
  allowed,
  updated_by
)
select
  u.institution_id,
  u.id,
  'bulk_lead_import',
  true,
  u.id
from public.users u
where u.id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and lower(u.email) = lower('jackrio0118@gmail.com')
  and u.status = 'ACTIVE'
on conflict (institution_id, staff_user_id, capability)
do update set
  allowed = excluded.allowed,
  updated_by = excluded.updated_by,
  updated_at = now();
