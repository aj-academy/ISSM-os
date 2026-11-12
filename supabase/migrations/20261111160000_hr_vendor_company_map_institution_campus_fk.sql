-- Enforce vendor-company → campus maps stay within the same institution.
-- App-layer already rejects cross-institution campus IDs; this closes the DB path.
-- Do not apply to shared QA or Production without separate authorization.
--
-- Rollback:
--   1) alter table public.hr_attendance_vendor_company_maps
--        drop constraint if exists hr_attendance_vendor_company_maps_institution_campus_fkey;
--   2) alter table public.hr_attendance_vendor_company_maps
--        add constraint hr_attendance_vendor_company_maps_campus_id_fkey
--        foreign key (campus_id) references public.campuses (id);
--   3) alter table public.campuses
--        drop constraint if exists campuses_institution_id_id_uidx;

begin;

-- Target for composite FK: (institution_id, id) is unique because id is already PK.
alter table public.campuses
  drop constraint if exists campuses_institution_id_id_uidx;

alter table public.campuses
  add constraint campuses_institution_id_id_uidx unique (institution_id, id);

-- Replace single-column campus FK with institution-scoped composite FK.
alter table public.hr_attendance_vendor_company_maps
  drop constraint if exists hr_attendance_vendor_company_maps_campus_id_fkey;

alter table public.hr_attendance_vendor_company_maps
  drop constraint if exists hr_attendance_vendor_company_maps_institution_campus_fkey;

alter table public.hr_attendance_vendor_company_maps
  add constraint hr_attendance_vendor_company_maps_institution_campus_fkey
  foreign key (institution_id, campus_id)
  references public.campuses (institution_id, id)
  on delete restrict;

comment on constraint hr_attendance_vendor_company_maps_institution_campus_fkey
  on public.hr_attendance_vendor_company_maps is
  'Campus on a vendor company map must belong to the same institution_id.';

commit;
