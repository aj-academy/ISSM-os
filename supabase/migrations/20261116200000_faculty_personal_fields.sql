-- Optional faculty personal fields. Institution-controlled columns stay protected
-- by faculty_profiles_guard_self_update. Do not apply to Production or shared QA yet.

alter table public.faculty_profiles
  add column if not exists alternate_phone text,
  add column if not exists personal_email text,
  add column if not exists address text,
  add column if not exists qualifications text,
  add column if not exists specialization text;

comment on column public.faculty_profiles.alternate_phone is
  'Optional personal contact phone. Not an official identifier.';
comment on column public.faculty_profiles.personal_email is
  'Optional personal email. Official login email remains official_email.';
comment on column public.faculty_profiles.address is
  'Optional postal address. No government id.';
comment on column public.faculty_profiles.qualifications is
  'Optional educational qualifications entered by the faculty member.';
comment on column public.faculty_profiles.specialization is
  'Optional professional specialization entered by the faculty member.';
