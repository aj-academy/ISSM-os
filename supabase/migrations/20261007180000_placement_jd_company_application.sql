-- Placement Requirement JD source + company application form foundation.
-- Additive only. Does not rewrite existing job_description text.
-- Does not implement notifications or Hiring Journey changes.
--
-- jd_source:
--   TYPED = canonical JD lives in job_description (default; all existing rows).
--   PDF   = canonical JD is the private storage object referenced by jd_pdf_* metadata.
--
-- application_method:
--   ISSM          = students apply via existing placement_registrations flow (default).
--   COMPANY_FORM  = students still use placement_registrations, then continue to
--                   company_application_url. Opening the URL is not a submission proof.
--
-- company_form_opened_at (placement_registrations):
--   First time the student continued to the configured external company form.
--   Does NOT mean the external form was submitted or accepted.
--   Repeated opens should preserve the first-open timestamp in application code.

-- ---------------------------------------------------------------------------
-- 1–3. JD source + PDF metadata on placement_drives
-- ---------------------------------------------------------------------------
alter table public.placement_drives
  add column jd_source text not null default 'TYPED';

alter table public.placement_drives
  add column jd_pdf_storage_bucket text;

alter table public.placement_drives
  add column jd_pdf_storage_path text;

alter table public.placement_drives
  add column jd_pdf_file_name text;

alter table public.placement_drives
  add column jd_pdf_mime_type text;

alter table public.placement_drives
  add column jd_pdf_size_bytes bigint;

alter table public.placement_drives
  add constraint placement_drives_jd_source_check
  check (jd_source in ('TYPED', 'PDF'));

alter table public.placement_drives
  add constraint placement_drives_jd_pdf_source_check
  check (
    jd_source <> 'PDF'
    or (
      nullif(btrim(jd_pdf_storage_bucket), '') is not null
      and nullif(btrim(jd_pdf_storage_path), '') is not null
    )
  );

alter table public.placement_drives
  add constraint placement_drives_jd_pdf_size_check
  check (jd_pdf_size_bytes is null or jd_pdf_size_bytes > 0);

alter table public.placement_drives
  add constraint placement_drives_jd_pdf_mime_check
  check (
    jd_pdf_mime_type is null
    or jd_pdf_mime_type = 'application/pdf'
  );

comment on column public.placement_drives.jd_source is
  'Canonical job description source. TYPED uses job_description. PDF uses private placement-documents storage metadata. Independent of application_method.';

comment on column public.placement_drives.jd_pdf_storage_bucket is
  'Private storage bucket for PDF JD. Expected: placement-documents.';

comment on column public.placement_drives.jd_pdf_storage_path is
  'Institution-scoped object path, e.g. {institution_id}/drives/{drive_id}/jd/{filename}.';

comment on column public.placement_drives.jd_pdf_file_name is
  'Original PDF file name shown to Placement staff and students.';

comment on column public.placement_drives.jd_pdf_mime_type is
  'MIME type for the uploaded JD PDF. Must be application/pdf when set.';

comment on column public.placement_drives.jd_pdf_size_bytes is
  'Uploaded JD PDF size in bytes.';

-- ---------------------------------------------------------------------------
-- 5–6. Application method + company application URL
-- ---------------------------------------------------------------------------
alter table public.placement_drives
  add column application_method text not null default 'ISSM';

alter table public.placement_drives
  add column company_application_url text;

alter table public.placement_drives
  add constraint placement_drives_application_method_check
  check (application_method in ('ISSM', 'COMPANY_FORM'));

alter table public.placement_drives
  add constraint placement_drives_company_application_url_check
  check (
    application_method <> 'COMPANY_FORM'
    or nullif(btrim(company_application_url), '') is not null
  );

comment on column public.placement_drives.application_method is
  'How students apply. ISSM uses the existing Placement registration flow. COMPANY_FORM still creates/reuses placement_registrations, then continues to company_application_url. Independent of jd_source.';

comment on column public.placement_drives.company_application_url is
  'External company application form URL when application_method = COMPANY_FORM. Scheme validation belongs in the application/service layer.';

-- ---------------------------------------------------------------------------
-- 7. Truthful company-form open tracking on canonical registrations
-- ---------------------------------------------------------------------------
alter table public.placement_registrations
  add column company_form_opened_at timestamptz;

comment on column public.placement_registrations.company_form_opened_at is
  'When the student first continued to the drive company_application_url. Not proof of external form submission. Prefer preserving first-open on repeated clicks.';

-- ---------------------------------------------------------------------------
-- 4. Private placement-documents storage bucket + operator-only policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'placement-documents',
  'placement-documents',
  false,
  10485760,
  array['application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Path: {institution_id}/drives/{drive_id}/jd/{safe_filename}
create or replace function public.placement_documents_storage_institution_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 1), '')::uuid;
$$;

create or replace function public.placement_documents_storage_path_is_jd(object_name text)
returns boolean
language sql
immutable
as $$
  select
    split_part(object_name, '/', 2) = 'drives'
    and nullif(split_part(object_name, '/', 3), '') is not null
    and split_part(object_name, '/', 4) = 'jd'
    and nullif(split_part(object_name, '/', 5), '') is not null;
$$;

create or replace function public.placement_documents_storage_can_manage(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and public.placement_documents_storage_path_is_jd(object_name)
    and public.placement_documents_storage_institution_id(object_name)
      = public.current_app_user_institution_id();
$$;

revoke all on function public.placement_documents_storage_institution_id(text)
  from public, anon;
revoke all on function public.placement_documents_storage_path_is_jd(text)
  from public, anon;
revoke all on function public.placement_documents_storage_can_manage(text)
  from public, anon;

grant execute on function public.placement_documents_storage_institution_id(text)
  to authenticated;
grant execute on function public.placement_documents_storage_path_is_jd(text)
  to authenticated;
grant execute on function public.placement_documents_storage_can_manage(text)
  to authenticated;

comment on function public.placement_documents_storage_can_manage(text) is
  'SECURITY DEFINER. Placement operators may manage institution-scoped JD PDF objects under {institution_id}/drives/{drive_id}/jd/. Students have no storage write access. Student PDF reads must use authorized server-side signed URLs.';

drop policy if exists placement_documents_storage_select on storage.objects;
drop policy if exists placement_documents_storage_insert on storage.objects;
drop policy if exists placement_documents_storage_update on storage.objects;
drop policy if exists placement_documents_storage_delete on storage.objects;

create policy placement_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

create policy placement_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

create policy placement_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  )
  with check (
    bucket_id = 'placement-documents'
    and public.placement_documents_storage_can_manage(name)
  );

-- No DELETE policy for authenticated — orphan cleanup uses service role only.
-- No student SELECT/INSERT/UPDATE policies — JD PDF student access is
-- server-authorized signed URL after drive visibility checks.
