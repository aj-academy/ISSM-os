-- ISSM College OS
-- Admissions Phase 4: Documents + Verification.
-- Additive only. Stacked on Phase 3B.
-- Private storage bucket admission-documents. No public URLs.
-- Does not implement MET, interviews, offers, fees, applicant portal, or student creation.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_documents_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_documents_reader() from public, anon;
grant execute on function public.is_admissions_documents_reader() to authenticated;

create or replace function public.is_admissions_documents_uploader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_applications_writer();
$$;

revoke all on function public.is_admissions_documents_uploader() from public, anon;
grant execute on function public.is_admissions_documents_uploader() to authenticated;

create or replace function public.is_admissions_documents_verifier()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_app_user_is_active()
    and public.current_user_has_module('ADMISSIONS')
    and (
      public.is_admissions_module_admin()
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
          and m.role_code in (
            'ADMISSIONS_ADMIN',
            'ADMISSIONS_MANAGER',
            'APPLICATION_REVIEWER'
          )
      )
    );
$$;

revoke all on function public.is_admissions_documents_verifier() from public, anon;
grant execute on function public.is_admissions_documents_verifier() to authenticated;

create or replace function public.is_admissions_documents_configurer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_setup_manager();
$$;

revoke all on function public.is_admissions_documents_configurer() from public, anon;
grant execute on function public.is_admissions_documents_configurer() to authenticated;

-- ---------------------------------------------------------------------------
-- admission_document_types
-- ---------------------------------------------------------------------------
create table public.admission_document_types (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  category text not null default 'OTHER',
  allowed_mime_types text[] not null default array['application/pdf', 'image/jpeg', 'image/png'],
  max_file_size_mb integer not null default 5,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_document_types_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_document_types_category_check check (
    category in (
      'IDENTITY', 'ACADEMIC', 'ADDRESS', 'TRANSFER',
      'CATEGORY', 'EMPLOYMENT', 'PHOTO', 'OTHER'
    )
  ),
  constraint admission_document_types_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_document_types_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_document_types_max_size_check check (
    max_file_size_mb >= 1 and max_file_size_mb <= 25
  ),
  constraint admission_document_types_mime_not_empty check (cardinality(allowed_mime_types) > 0)
);

comment on table public.admission_document_types is
  'Institution-scoped Admissions document type master. Soft deactivate only.';

create unique index admission_document_types_institution_code_uidx
  on public.admission_document_types (institution_id, lower(btrim(code)));
create unique index admission_document_types_id_institution_uidx
  on public.admission_document_types (id, institution_id);
create index admission_document_types_institution_status_idx
  on public.admission_document_types (institution_id, status);

create trigger admission_document_types_set_updated_at
before update on public.admission_document_types
for each row execute function public.set_updated_at();

alter table public.admission_document_types enable row level security;
alter table public.admission_document_types force row level security;
revoke all on table public.admission_document_types from public, anon, authenticated;
grant select, insert, update on table public.admission_document_types to authenticated;

create policy admission_document_types_select_reader
  on public.admission_document_types for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_reader()
  );

create policy admission_document_types_insert_configurer
  on public.admission_document_types for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  );

create policy admission_document_types_update_configurer
  on public.admission_document_types for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_document_requirements
-- ---------------------------------------------------------------------------
create table public.admission_document_requirements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  document_type_id uuid not null
    references public.admission_document_types (id) on delete restrict,
  requirement_level text not null default 'REQUIRED',
  display_order integer not null default 100,
  instructions text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_document_requirements_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_document_requirements_type_institution_fkey
    foreign key (document_type_id, institution_id)
    references public.admission_document_types (id, institution_id)
    on delete restrict,
  constraint admission_document_requirements_level_check check (
    requirement_level in ('REQUIRED', 'OPTIONAL')
  ),
  constraint admission_document_requirements_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint admission_document_requirements_display_order_check check (display_order >= 0)
);

comment on table public.admission_document_requirements is
  'Maps document types to an admission programme offering as REQUIRED or OPTIONAL.';

create unique index admission_document_requirements_id_institution_uidx
  on public.admission_document_requirements (id, institution_id);
create unique index admission_document_requirements_active_offering_type_uidx
  on public.admission_document_requirements (admission_program_offering_id, document_type_id)
  where status = 'ACTIVE';
create index admission_document_requirements_offering_idx
  on public.admission_document_requirements (admission_program_offering_id, display_order);
create index admission_document_requirements_institution_status_idx
  on public.admission_document_requirements (institution_id, status);

create trigger admission_document_requirements_set_updated_at
before update on public.admission_document_requirements
for each row execute function public.set_updated_at();

create or replace function public.admission_document_requirements_assert_parents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type public.admission_document_types%rowtype;
begin
  select * into v_type
  from public.admission_document_types
  where id = new.document_type_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: document type was not found in this institution';
  end if;
  if v_type.status <> 'ACTIVE' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: inactive document types cannot be required';
  end if;
  if not exists (
    select 1 from public.admission_program_offerings o
    where o.id = new.admission_program_offering_id
      and o.institution_id = new.institution_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: programme offering was not found in this institution';
  end if;
  return new;
end;
$$;

revoke all on function public.admission_document_requirements_assert_parents()
  from public, anon, authenticated;

create trigger admission_document_requirements_assert_parents
before insert or update of admission_program_offering_id, document_type_id, institution_id, status
on public.admission_document_requirements
for each row execute function public.admission_document_requirements_assert_parents();

alter table public.admission_document_requirements enable row level security;
alter table public.admission_document_requirements force row level security;
revoke all on table public.admission_document_requirements from public, anon, authenticated;
grant select, insert, update on table public.admission_document_requirements to authenticated;

create policy admission_document_requirements_select_reader
  on public.admission_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_reader()
  );

create policy admission_document_requirements_insert_configurer
  on public.admission_document_requirements for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  );

create policy admission_document_requirements_update_configurer
  on public.admission_document_requirements for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_configurer()
  );

-- ---------------------------------------------------------------------------
-- admission_application_documents
-- ---------------------------------------------------------------------------
create table public.admission_application_documents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  document_type_id uuid not null references public.admission_document_types (id) on delete restrict,
  document_requirement_id uuid
    references public.admission_document_requirements (id) on delete restrict,
  storage_bucket text not null default 'admission-documents',
  storage_path text not null,
  original_file_name text not null,
  mime_type text not null,
  file_size_bytes integer not null,
  document_status text not null default 'UPLOADED',
  version integer not null default 1,
  is_current boolean not null default true,
  rejection_reason text,
  submitted_at timestamptz not null default now(),
  submitted_by uuid references public.users (id) on delete restrict,
  verified_at timestamptz,
  verified_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_application_documents_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_application_documents_type_institution_fkey
    foreign key (document_type_id, institution_id)
    references public.admission_document_types (id, institution_id)
    on delete restrict,
  constraint admission_application_documents_status_check check (
    document_status in ('UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED')
  ),
  constraint admission_application_documents_version_check check (version >= 1),
  constraint admission_application_documents_size_check check (file_size_bytes > 0),
  constraint admission_application_documents_path_not_blank check (length(btrim(storage_path)) > 0),
  constraint admission_application_documents_name_not_blank check (length(btrim(original_file_name)) > 0),
  constraint admission_application_documents_rejection_reason_check check (
    (document_status = 'REJECTED' and length(btrim(coalesce(rejection_reason, ''))) > 0)
    or (document_status is distinct from 'REJECTED')
  ),
  constraint admission_application_documents_verified_consistency_check check (
    (document_status = 'VERIFIED' and verified_at is not null and verified_by is not null)
    or (document_status is distinct from 'VERIFIED')
  )
);

comment on table public.admission_application_documents is
  'Submitted application document versions in private storage. Current version flagged by is_current.';

create unique index admission_application_documents_id_institution_uidx
  on public.admission_application_documents (id, institution_id);
create unique index admission_application_documents_current_uidx
  on public.admission_application_documents (application_id, document_type_id)
  where is_current = true;
create unique index admission_application_documents_version_uidx
  on public.admission_application_documents (application_id, document_type_id, version);
create index admission_application_documents_application_idx
  on public.admission_application_documents (application_id, document_status);
create index admission_application_documents_institution_status_idx
  on public.admission_application_documents (institution_id, document_status);
create index admission_application_documents_storage_path_uidx
  on public.admission_application_documents (storage_bucket, storage_path);

create trigger admission_application_documents_set_updated_at
before update on public.admission_application_documents
for each row execute function public.set_updated_at();

create or replace function public.admission_application_documents_assert_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.admission_applications%rowtype;
  v_req public.admission_document_requirements%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.storage_path is distinct from old.storage_path
       or new.storage_bucket is distinct from old.storage_bucket
       or new.version is distinct from old.version
       or new.application_id is distinct from old.application_id
       or new.document_type_id is distinct from old.document_type_id then
      raise exception 'ADMISSIONS_VALIDATION: storage path, version, and document identity are immutable';
    end if;
  end if;

  select * into v_app
  from public.admission_applications
  where id = new.application_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: application was not found in this institution';
  end if;

  if new.document_requirement_id is not null then
    select * into v_req
    from public.admission_document_requirements
    where id = new.document_requirement_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: document requirement was not found';
    end if;
    if v_req.document_type_id is distinct from new.document_type_id then
      raise exception 'ADMISSIONS_VALIDATION: requirement document type mismatch';
    end if;
    if v_req.admission_program_offering_id is distinct from v_app.admission_program_offering_id then
      raise exception 'ADMISSIONS_VALIDATION: requirement does not belong to this application offering';
    end if;
  end if;

  if position(new.institution_id::text in new.storage_path) <> 1 then
    raise exception 'ADMISSIONS_VALIDATION: storage path must be institution-scoped';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_application_documents_assert_integrity()
  from public, anon, authenticated;

create trigger admission_application_documents_assert_integrity
before insert or update on public.admission_application_documents
for each row execute function public.admission_application_documents_assert_integrity();

alter table public.admission_application_documents enable row level security;
alter table public.admission_application_documents force row level security;
revoke all on table public.admission_application_documents from public, anon, authenticated;
grant select, insert, update on table public.admission_application_documents to authenticated;

create policy admission_application_documents_select_reader
  on public.admission_application_documents for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_reader()
  );

create policy admission_application_documents_insert_uploader
  on public.admission_application_documents for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_uploader()
  );

create policy admission_application_documents_update_uploader
  on public.admission_application_documents for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_documents_uploader()
      or public.is_admissions_documents_verifier()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_documents_uploader()
      or public.is_admissions_documents_verifier()
    )
  );

-- ---------------------------------------------------------------------------
-- admission_document_verification_events (append-only)
-- ---------------------------------------------------------------------------
create table public.admission_document_verification_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_document_id uuid not null
    references public.admission_application_documents (id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_document_verification_events_doc_institution_fkey
    foreign key (application_document_id, institution_id)
    references public.admission_application_documents (id, institution_id)
    on delete restrict,
  constraint admission_document_verification_events_to_status_check check (
    to_status in ('UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED')
  )
);

comment on table public.admission_document_verification_events is
  'Append-only verification history for application documents.';

create index admission_document_verification_events_doc_idx
  on public.admission_document_verification_events (application_document_id, performed_at desc);
create index admission_document_verification_events_institution_idx
  on public.admission_document_verification_events (institution_id, performed_at desc);

alter table public.admission_document_verification_events enable row level security;
alter table public.admission_document_verification_events force row level security;
revoke all on table public.admission_document_verification_events from public, anon, authenticated;
grant select, insert on table public.admission_document_verification_events to authenticated;

create policy admission_document_verification_events_select_reader
  on public.admission_document_verification_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_documents_reader()
  );

create policy admission_document_verification_events_insert_writer
  on public.admission_document_verification_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_documents_uploader()
      or public.is_admissions_documents_verifier()
    )
  );

-- ---------------------------------------------------------------------------
-- Private storage bucket + policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admission-documents',
  'admission-documents',
  false,
  26214400,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.admissions_storage_object_institution_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 1), '')::uuid;
$$;

revoke all on function public.admissions_storage_object_institution_id(text)
  from public, anon;
grant execute on function public.admissions_storage_object_institution_id(text) to authenticated;

drop policy if exists admission_documents_storage_select on storage.objects;
drop policy if exists admission_documents_storage_insert on storage.objects;
drop policy if exists admission_documents_storage_update on storage.objects;
drop policy if exists admission_documents_storage_delete on storage.objects;

create policy admission_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and public.admissions_storage_object_institution_id(name)
      = public.current_app_user_institution_id()
    and public.is_admissions_documents_reader()
  );

create policy admission_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and public.admissions_storage_object_institution_id(name)
      = public.current_app_user_institution_id()
    and public.is_admissions_documents_uploader()
  );

create policy admission_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'admission-documents'
    and public.admissions_storage_object_institution_id(name)
      = public.current_app_user_institution_id()
    and public.is_admissions_documents_uploader()
  )
  with check (
    bucket_id = 'admission-documents'
    and public.admissions_storage_object_institution_id(name)
      = public.current_app_user_institution_id()
    and public.is_admissions_documents_uploader()
  );

-- No delete policy for authenticated — orphan cleanup uses service role only.

-- ---------------------------------------------------------------------------
-- Verification transition RPC (atomic status + event + audit)
-- ---------------------------------------------------------------------------
create or replace function public.transition_admission_application_document(
  p_document_id uuid,
  p_to_status text,
  p_reason text,
  p_remarks text
)
returns public.admission_application_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_application_documents%rowtype;
  v_row public.admission_application_documents%rowtype;
  v_allowed boolean := false;
begin
  if not public.is_admissions_documents_verifier() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_application_documents
  where id = p_document_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: document was not found';
  end if;

  if not v_before.is_current then
    raise exception 'ADMISSIONS_VALIDATION: only the current document version can be verified';
  end if;

  if p_to_status = 'UNDER_REVIEW' and v_before.document_status = 'UPLOADED' then
    v_allowed := true;
  elsif p_to_status = 'VERIFIED' and v_before.document_status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  elsif p_to_status = 'REJECTED' and v_before.document_status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'ADMISSIONS_VALIDATION: document cannot move from % to %',
      v_before.document_status, p_to_status;
  end if;

  if p_to_status = 'REJECTED' and length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: rejection reason is required';
  end if;

  update public.admission_application_documents
  set document_status = p_to_status,
      rejection_reason = case when p_to_status = 'REJECTED' then btrim(p_reason) else null end,
      verified_at = case when p_to_status = 'VERIFIED' then now() else null end,
      verified_by = case when p_to_status = 'VERIFIED' then auth.uid() else null end,
      updated_at = now()
  where id = p_document_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_document_verification_events (
    institution_id, application_document_id, from_status, to_status,
    reason, remarks, performed_by
  ) values (
    v_inst, v_row.id, v_before.document_status, p_to_status,
    nullif(btrim(coalesce(p_reason, '')), ''),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    case
      when p_to_status = 'VERIFIED' then 'DOCUMENT_VERIFIED'
      when p_to_status = 'REJECTED' then 'DOCUMENT_REJECTED'
      else 'DOCUMENT_UNDER_REVIEW'
    end,
    'ADMISSION_APPLICATION_DOCUMENT',
    v_row.id,
    jsonb_build_object(
      'id', v_before.id,
      'application_id', v_before.application_id,
      'document_type_id', v_before.document_type_id,
      'version', v_before.version,
      'status', v_before.document_status
    ),
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'document_type_id', v_row.document_type_id,
      'version', v_row.version,
      'status', v_row.document_status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.transition_admission_application_document(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_admission_application_document(uuid, text, text, text)
  to authenticated;
