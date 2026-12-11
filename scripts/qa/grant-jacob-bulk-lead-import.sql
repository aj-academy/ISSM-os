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

-- Set acting admin UUID before execute (do not use Jacob as updated_by in Production).
-- \set acting_admin_id 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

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
  coalesce(
    nullif(current_setting('issm.acting_admin_id', true), '')::uuid,
    (
      select m.user_id
      from public.admissions_staff_memberships m
      where m.institution_id = u.institution_id
        and m.status = 'ACTIVE'
        and m.role_code = 'ADMISSIONS_ADMIN'
      order by m.updated_at desc
      limit 1
    ),
    u.id
  )
from public.users u
where u.id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and lower(u.email) = lower('jackrio0118@gmail.com')
  and u.status = 'ACTIVE'
on conflict (institution_id, staff_user_id, capability)
do update set
  allowed = excluded.allowed,
  updated_by = excluded.updated_by,
  updated_at = now();
