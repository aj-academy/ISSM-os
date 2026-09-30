-- ISSM College OS
-- Academics Documents + Announcements Phase 1
-- Additive only. Private storage bucket academic-documents. Mutations via RPC.
-- Apply after academics assessment foundation helpers and notification_events.
-- Does NOT create Documents/Announcements UI wiring.

-- ===========================================================================
-- academic_documents
-- ===========================================================================
create table public.academic_documents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  owner_type text not null,
  student_profile_id uuid references public.student_profiles (id) on delete restrict,
  faculty_profile_id uuid references public.faculty_profiles (id) on delete restrict,
  category text not null,
  title text not null,
  description text,
  storage_path text not null,
  original_file_name text not null,
  mime_type text not null,
  file_size_bytes bigint not null,
  status text not null default 'ACTIVE',
  uploaded_by uuid not null references public.users (id) on delete restrict,
  archived_at timestamptz,
  archived_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_documents_owner_type_check check (
    owner_type in ('STUDENT', 'FACULTY')
  ),
  constraint academic_documents_owner_integrity_check check (
    (
      owner_type = 'STUDENT'
      and student_profile_id is not null
      and faculty_profile_id is null
    )
    or (
      owner_type = 'FACULTY'
      and faculty_profile_id is not null
      and student_profile_id is null
    )
  ),
  constraint academic_documents_category_check check (
    category in (
      'STUDENT_CERTIFICATE',
      'STUDENT_ACADEMIC_RECORD',
      'STUDENT_SUPPORTING_FILE',
      'STUDENT_INSTITUTIONAL',
      'FACULTY_TRAINING_MATERIAL',
      'FACULTY_ACADEMIC_RECORD',
      'FACULTY_SUPPORTING_FILE'
    )
  ),
  constraint academic_documents_category_owner_coherence_check check (
    (
      owner_type = 'STUDENT'
      and category in (
        'STUDENT_CERTIFICATE',
        'STUDENT_ACADEMIC_RECORD',
        'STUDENT_SUPPORTING_FILE',
        'STUDENT_INSTITUTIONAL'
      )
    )
    or (
      owner_type = 'FACULTY'
      and category in (
        'FACULTY_TRAINING_MATERIAL',
        'FACULTY_ACADEMIC_RECORD',
        'FACULTY_SUPPORTING_FILE'
      )
    )
  ),
  constraint academic_documents_title_len_check check (
    char_length(btrim(title)) >= 1 and char_length(title) <= 200
  ),
  constraint academic_documents_description_len_check check (
    description is null or char_length(description) <= 2000
  ),
  constraint academic_documents_storage_path_not_blank check (
    length(btrim(storage_path)) > 0
  ),
  constraint academic_documents_original_file_name_check check (
    char_length(btrim(original_file_name)) >= 1
    and char_length(original_file_name) <= 255
    and position('/' in original_file_name) = 0
    and position(chr(92) in original_file_name) = 0
  ),
  constraint academic_documents_mime_type_check check (
    mime_type in ('application/pdf', 'image/jpeg', 'image/png')
  ),
  constraint academic_documents_file_size_check check (
    file_size_bytes > 0 and file_size_bytes <= 5242880
  ),
  constraint academic_documents_status_check check (
    status in ('ACTIVE', 'ARCHIVED')
  ),
  constraint academic_documents_archive_fields_check check (
    (
      status = 'ACTIVE'
      and archived_at is null
      and archived_by is null
    )
    or (
      status = 'ARCHIVED'
      and archived_at is not null
      and archived_by is not null
    )
  ),
  constraint academic_documents_storage_path_uidx unique (storage_path)
);

create index academic_documents_institution_idx
  on public.academic_documents (institution_id);
create index academic_documents_student_profile_idx
  on public.academic_documents (student_profile_id);
create index academic_documents_faculty_profile_idx
  on public.academic_documents (faculty_profile_id);
create index academic_documents_status_idx
  on public.academic_documents (status);

create trigger academic_documents_set_updated_at
before update on public.academic_documents
for each row execute function public.set_updated_at();

comment on table public.academic_documents is
  'Institution-scoped academic document metadata. Files live in private storage bucket academic-documents. Mutations via RPC only.';

-- ===========================================================================
-- academic_announcements
-- ===========================================================================
create table public.academic_announcements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  title text not null,
  body text not null,
  audience_type text not null,
  programme_id uuid references public.programmes (id) on delete restrict,
  batch_id uuid references public.batches (id) on delete restrict,
  semester_id uuid references public.semesters (id) on delete restrict,
  section_id uuid references public.sections (id) on delete restrict,
  status text not null default 'DRAFT',
  published_at timestamptz,
  published_by uuid references public.users (id) on delete restrict,
  archived_at timestamptz,
  archived_by uuid references public.users (id) on delete restrict,
  created_by uuid not null references public.users (id) on delete restrict,
  updated_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint academic_announcements_title_len_check check (
    char_length(btrim(title)) >= 1 and char_length(title) <= 200
  ),
  constraint academic_announcements_body_len_check check (
    char_length(btrim(body)) >= 1 and char_length(body) <= 5000
  ),
  constraint academic_announcements_audience_type_check check (
    audience_type in (
      'ALL_ACADEMICS',
      'PROGRAMME',
      'BATCH',
      'SEMESTER',
      'SECTION',
      'FACULTY',
      'STUDENTS'
    )
  ),
  constraint academic_announcements_audience_scope_check check (
    (
      audience_type in ('ALL_ACADEMICS', 'FACULTY', 'STUDENTS')
      and programme_id is null
      and batch_id is null
      and semester_id is null
      and section_id is null
    )
    or (
      audience_type = 'PROGRAMME'
      and programme_id is not null
      and batch_id is null
      and semester_id is null
      and section_id is null
    )
    or (
      audience_type = 'BATCH'
      and programme_id is not null
      and batch_id is not null
      and semester_id is null
      and section_id is null
    )
    or (
      audience_type = 'SEMESTER'
      and programme_id is not null
      and batch_id is not null
      and semester_id is not null
      and section_id is null
    )
    or (
      audience_type = 'SECTION'
      and programme_id is not null
      and batch_id is not null
      and semester_id is not null
      and section_id is not null
    )
  ),
  constraint academic_announcements_status_check check (
    status in ('DRAFT', 'PUBLISHED', 'ARCHIVED')
  ),
  constraint academic_announcements_status_fields_check check (
    (
      status = 'DRAFT'
      and published_at is null
      and published_by is null
      and archived_at is null
      and archived_by is null
    )
    or (
      status = 'PUBLISHED'
      and published_at is not null
      and published_by is not null
      and archived_at is null
      and archived_by is null
    )
    or (
      status = 'ARCHIVED'
      and archived_at is not null
      and archived_by is not null
    )
  )
);

create index academic_announcements_institution_status_idx
  on public.academic_announcements (institution_id, status, created_at desc);
create index academic_announcements_audience_idx
  on public.academic_announcements (institution_id, audience_type, status);
create index academic_announcements_programme_idx
  on public.academic_announcements (programme_id);
create index academic_announcements_batch_idx
  on public.academic_announcements (batch_id);
create index academic_announcements_semester_idx
  on public.academic_announcements (semester_id);
create index academic_announcements_section_idx
  on public.academic_announcements (section_id);

create trigger academic_announcements_set_updated_at
before update on public.academic_announcements
for each row execute function public.set_updated_at();

comment on table public.academic_announcements is
  'Institution-scoped academic announcements. Draft/publish/archive via RPC. Publish fans out ANNOUNCEMENT_PUBLISHED notifications server-side.';

-- ===========================================================================
-- Storage bucket academic-documents
-- ===========================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'academic-documents',
  'academic-documents',
  false,
  5242880,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Path: {institution_id}/{owner_type}/{owner_profile_id}/{document_id}/{safe_filename}
create or replace function public.academic_documents_storage_institution_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 1), '')::uuid;
$$;

create or replace function public.academic_documents_storage_owner_type(object_name text)
returns text
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 2), '');
$$;

create or replace function public.academic_documents_storage_owner_profile_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 3), '')::uuid;
$$;

revoke all on function public.academic_documents_storage_institution_id(text)
  from public, anon;
revoke all on function public.academic_documents_storage_owner_type(text)
  from public, anon;
revoke all on function public.academic_documents_storage_owner_profile_id(text)
  from public, anon;

grant execute on function public.academic_documents_storage_institution_id(text) to authenticated;
grant execute on function public.academic_documents_storage_owner_type(text) to authenticated;
grant execute on function public.academic_documents_storage_owner_profile_id(text) to authenticated;

create or replace function public.academic_documents_storage_can_access(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and public.academic_documents_storage_institution_id(object_name)
      = public.current_app_user_institution_id()
    and (
      public.is_academic_admin()
      or public.is_faculty_coordinator()
      or (
        public.academic_documents_storage_owner_type(object_name) = 'STUDENT'
        and public.academic_documents_storage_owner_profile_id(object_name)
          = public.current_student_profile_id()
      )
      or (
        public.academic_documents_storage_owner_type(object_name) = 'FACULTY'
        and public.academic_documents_storage_owner_profile_id(object_name)
          = public.current_faculty_profile_id()
      )
    );
$$;

revoke all on function public.academic_documents_storage_can_access(text)
  from public, anon;
grant execute on function public.academic_documents_storage_can_access(text) to authenticated;

drop policy if exists academic_documents_storage_select on storage.objects;
drop policy if exists academic_documents_storage_insert on storage.objects;
drop policy if exists academic_documents_storage_update on storage.objects;
drop policy if exists academic_documents_storage_delete on storage.objects;

create policy academic_documents_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

create policy academic_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

create policy academic_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  )
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_access(name)
  );

-- No DELETE policy for authenticated — orphan cleanup uses service role only.

-- ===========================================================================
-- Internal helpers (documents + announcements)
-- ===========================================================================
create or replace function public.academic_documents_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    when public.is_faculty_coordinator() then 'FACULTY_COORDINATOR'
    when public.current_faculty_profile_id() is not null then 'FACULTY'
    when public.current_student_profile_id() is not null then 'STUDENT'
    else null
  end;
$$;

revoke all on function public.academic_documents_actor_role()
  from public, anon, authenticated;

create or replace function public.academic_announcements_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    when public.is_faculty_coordinator() then 'FACULTY_COORDINATOR'
    when public.current_faculty_profile_id() is not null then 'FACULTY'
    when public.current_student_profile_id() is not null then 'STUDENT'
    else null
  end;
$$;

revoke all on function public.academic_announcements_actor_role()
  from public, anon, authenticated;

create or replace function public.academic_documents_write_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.academic_documents_actor_role();
  if v_role is null then
    raise exception 'DOCUMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    'ACADEMIC_DOCUMENT',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_documents_write_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

create or replace function public.academic_announcements_write_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.academic_announcements_actor_role();
  if v_role is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    'ACADEMIC_ANNOUNCEMENT',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_announcements_write_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

create or replace function public.academic_documents_coordinator_can_access_owner(
  p_owner_type text,
  p_owner_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and (
      (
        p_owner_type = 'STUDENT'
        and exists (
          select 1
          from public.student_academic_enrolments e
          where e.student_profile_id = p_owner_profile_id
            and e.institution_id = public.current_app_user_institution_id()
            and e.status = 'ACTIVE'
            and public.coordinator_has_scope(
              e.programme_id,
              e.batch_id,
              e.semester_id,
              e.section_id
            )
        )
      )
      or (
        p_owner_type = 'FACULTY'
        and exists (
          select 1
          from public.faculty_assignments a
          where a.faculty_profile_id = p_owner_profile_id
            and a.institution_id = public.current_app_user_institution_id()
            and a.status = 'ACTIVE'
            and public.coordinator_has_scope(
              a.programme_id,
              a.batch_id,
              a.semester_id,
              a.section_id
            )
        )
      )
    );
$$;

revoke all on function public.academic_documents_coordinator_can_access_owner(text, uuid)
  from public, anon, authenticated;

create or replace function public.academic_announcements_coordinator_can_manage(
  p_audience_type text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and (
      p_audience_type in ('ALL_ACADEMICS', 'FACULTY', 'STUDENTS')
      or (
        p_audience_type in ('PROGRAMME', 'BATCH', 'SEMESTER', 'SECTION')
        and p_programme_id is not null
        and public.coordinator_has_scope(
          p_programme_id,
          p_batch_id,
          p_semester_id,
          p_section_id
        )
      )
    );
$$;

revoke all on function public.academic_announcements_coordinator_can_manage(text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.academic_announcements_validate_scope(
  p_institution_id uuid,
  p_audience_type text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_programme public.programmes%rowtype;
  v_batch public.batches%rowtype;
  v_semester public.semesters%rowtype;
  v_section public.sections%rowtype;
begin
  if p_audience_type is null
     or p_audience_type not in (
       'ALL_ACADEMICS', 'PROGRAMME', 'BATCH', 'SEMESTER', 'SECTION', 'FACULTY', 'STUDENTS'
     ) then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_audience_type in ('ALL_ACADEMICS', 'FACULTY', 'STUDENTS') then
    if p_programme_id is not null
       or p_batch_id is not null
       or p_semester_id is not null
       or p_section_id is not null then
      raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    return;
  end if;

  if p_programme_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_programme
  from public.programmes
  where id = p_programme_id
    and institution_id = p_institution_id;
  if not found then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_audience_type = 'PROGRAMME' then
    if p_batch_id is not null or p_semester_id is not null or p_section_id is not null then
      raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    return;
  end if;

  if p_batch_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_batch
  from public.batches
  where id = p_batch_id
    and institution_id = p_institution_id;
  if not found then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;
  if v_batch.programme_id is distinct from p_programme_id then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_audience_type = 'BATCH' then
    if p_semester_id is not null or p_section_id is not null then
      raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    return;
  end if;

  if p_semester_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_semester
  from public.semesters
  where id = p_semester_id
    and institution_id = p_institution_id;
  if not found then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;
  if v_semester.programme_id is distinct from p_programme_id then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_audience_type = 'SEMESTER' then
    if p_section_id is not null then
      raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    return;
  end if;

  -- SECTION
  if p_section_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_section
  from public.sections
  where id = p_section_id
    and institution_id = p_institution_id;
  if not found then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;
  if v_section.batch_id is distinct from p_batch_id
     or v_section.semester_id is distinct from p_semester_id then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.academic_announcements_validate_scope(uuid, text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.academic_announcements_require_mutate_auth(
  p_audience_type text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_app_user_institution_id() is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if public.is_academic_admin() then
    return;
  end if;

  if public.academic_announcements_coordinator_can_manage(
    p_audience_type,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  ) then
    return;
  end if;

  raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_announcements_require_mutate_auth(text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

-- Fan-out recipients for a published announcement (internal).
create or replace function public.academic_announcements_recipient_user_ids(
  p_announcement public.academic_announcements
)
returns table (
  user_id uuid,
  kind text
)
language sql
stable
security definer
set search_path = public
as $$
  with student_recipients as (
    select distinct sp.user_id, 'STUDENT'::text as kind
    from public.student_academic_enrolments e
    join public.student_profiles sp on sp.id = e.student_profile_id
    join public.users u on u.id = sp.user_id
    where e.institution_id = p_announcement.institution_id
      and e.status = 'ACTIVE'
      and sp.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and (
        p_announcement.audience_type in ('ALL_ACADEMICS', 'STUDENTS')
        or (
          p_announcement.audience_type = 'PROGRAMME'
          and e.programme_id = p_announcement.programme_id
        )
        or (
          p_announcement.audience_type = 'BATCH'
          and e.programme_id = p_announcement.programme_id
          and e.batch_id = p_announcement.batch_id
        )
        or (
          p_announcement.audience_type = 'SEMESTER'
          and e.programme_id = p_announcement.programme_id
          and e.batch_id = p_announcement.batch_id
          and e.semester_id = p_announcement.semester_id
        )
        or (
          p_announcement.audience_type = 'SECTION'
          and e.programme_id = p_announcement.programme_id
          and e.batch_id = p_announcement.batch_id
          and e.semester_id = p_announcement.semester_id
          and e.section_id = p_announcement.section_id
        )
      )
  ),
  faculty_recipients as (
    select distinct fp.user_id, 'FACULTY'::text as kind
    from public.faculty_profiles fp
    join public.users u on u.id = fp.user_id
    where fp.institution_id = p_announcement.institution_id
      and fp.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and (
        p_announcement.audience_type in ('ALL_ACADEMICS', 'FACULTY')
        or (
          p_announcement.audience_type in ('PROGRAMME', 'BATCH', 'SEMESTER', 'SECTION')
          and exists (
            select 1
            from public.faculty_assignments a
            where a.faculty_profile_id = fp.id
              and a.institution_id = p_announcement.institution_id
              and a.status = 'ACTIVE'
              and (
                (
                  p_announcement.audience_type = 'PROGRAMME'
                  and a.programme_id = p_announcement.programme_id
                )
                or (
                  p_announcement.audience_type = 'BATCH'
                  and a.programme_id = p_announcement.programme_id
                  and a.batch_id = p_announcement.batch_id
                )
                or (
                  p_announcement.audience_type = 'SEMESTER'
                  and a.programme_id = p_announcement.programme_id
                  and a.batch_id = p_announcement.batch_id
                  and a.semester_id = p_announcement.semester_id
                )
                or (
                  p_announcement.audience_type = 'SECTION'
                  and a.programme_id = p_announcement.programme_id
                  and a.batch_id = p_announcement.batch_id
                  and a.semester_id = p_announcement.semester_id
                  and a.section_id = p_announcement.section_id
                )
              )
          )
        )
      )
  )
  select distinct on (r.user_id) r.user_id, r.kind
  from (
    select * from student_recipients
    union all
    select * from faculty_recipients
  ) r
  order by r.user_id, r.kind;
$$;

revoke all on function public.academic_announcements_recipient_user_ids(public.academic_announcements)
  from public, anon, authenticated;

-- ===========================================================================
-- Document RPCs
-- ===========================================================================
create or replace function public.register_academic_document(
  p_id uuid,
  p_owner_type text,
  p_owner_profile_id uuid,
  p_category text,
  p_title text,
  p_description text,
  p_storage_path text,
  p_original_file_name text,
  p_mime_type text,
  p_file_size_bytes bigint
)
returns public.academic_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_owner_type text := upper(nullif(btrim(coalesce(p_owner_type, '')), ''));
  v_category text := upper(nullif(btrim(coalesce(p_category, '')), ''));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_file_name text := nullif(btrim(coalesce(p_original_file_name, '')), '');
  v_mime text := nullif(btrim(coalesce(p_mime_type, '')), '');
  v_path text := nullif(btrim(coalesce(p_storage_path, '')), '');
  v_expected_path text;
  v_student_id uuid;
  v_faculty_id uuid;
  v_profile_inst uuid;
  v_row public.academic_documents;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'DOCUMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_id is null or p_owner_profile_id is null then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_owner_type is null or v_owner_type not in ('STUDENT', 'FACULTY') then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_category is null then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_owner_type = 'STUDENT' and v_category not in (
    'STUDENT_CERTIFICATE',
    'STUDENT_ACADEMIC_RECORD',
    'STUDENT_SUPPORTING_FILE',
    'STUDENT_INSTITUTIONAL'
  ) then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_owner_type = 'FACULTY' and v_category not in (
    'FACULTY_TRAINING_MATERIAL',
    'FACULTY_ACADEMIC_RECORD',
    'FACULTY_SUPPORTING_FILE'
  ) then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_description is not null and char_length(v_description) > 2000 then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_file_name is null
     or char_length(v_file_name) > 255
     or position('/' in v_file_name) > 0
     or position(chr(92) in v_file_name) > 0 then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_mime is null or v_mime not in ('application/pdf', 'image/jpeg', 'image/png') then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 5242880 then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_path is null then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  v_expected_path :=
    v_inst::text || '/' || v_owner_type || '/' || p_owner_profile_id::text
    || '/' || p_id::text || '/' || v_file_name;

  if v_path is distinct from v_expected_path then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  -- Auth: admin OR coordinator (scoped) OR own profile
  if public.is_academic_admin() then
    null;
  elsif public.academic_documents_coordinator_can_access_owner(v_owner_type, p_owner_profile_id) then
    null;
  elsif v_owner_type = 'STUDENT'
        and p_owner_profile_id = public.current_student_profile_id() then
    null;
  elsif v_owner_type = 'FACULTY'
        and p_owner_profile_id = public.current_faculty_profile_id() then
    null;
  else
    raise exception 'DOCUMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_owner_type = 'STUDENT' then
    select sp.institution_id into v_profile_inst
    from public.student_profiles sp
    where sp.id = p_owner_profile_id
      and sp.status = 'ACTIVE';
    if v_profile_inst is distinct from v_inst then
      raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    v_student_id := p_owner_profile_id;
    v_faculty_id := null;
  else
    select fp.institution_id into v_profile_inst
    from public.faculty_profiles fp
    where fp.id = p_owner_profile_id
      and fp.status = 'ACTIVE';
    if v_profile_inst is distinct from v_inst then
      raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
    end if;
    v_faculty_id := p_owner_profile_id;
    v_student_id := null;
  end if;

  insert into public.academic_documents (
    id,
    institution_id,
    owner_type,
    student_profile_id,
    faculty_profile_id,
    category,
    title,
    description,
    storage_path,
    original_file_name,
    mime_type,
    file_size_bytes,
    status,
    uploaded_by
  ) values (
    p_id,
    v_inst,
    v_owner_type,
    v_student_id,
    v_faculty_id,
    v_category,
    v_title,
    v_description,
    v_path,
    v_file_name,
    v_mime,
    p_file_size_bytes,
    'ACTIVE',
    v_actor
  )
  returning * into v_row;

  perform public.academic_documents_write_audit(
    'ACADEMIC_DOCUMENT_UPLOAD',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );

  return v_row;
end;
$$;

create or replace function public.archive_academic_document(p_id uuid)
returns public.academic_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_before public.academic_documents;
  v_after public.academic_documents;
  v_owner_type text;
  v_owner_profile_id uuid;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'DOCUMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_id is null then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select *
    into v_before
  from public.academic_documents d
  where d.id = p_id
    and d.institution_id = v_inst
  for update;

  if not found then
    raise exception 'DOCUMENTS_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_before.status <> 'ACTIVE' then
    raise exception 'DOCUMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  v_owner_type := v_before.owner_type;
  v_owner_profile_id := coalesce(v_before.student_profile_id, v_before.faculty_profile_id);

  -- Students cannot archive (domain: Academic Admin | Coordinator | Faculty)
  if public.is_academic_admin() then
    null;
  elsif public.academic_documents_coordinator_can_access_owner(v_owner_type, v_owner_profile_id) then
    null;
  elsif v_owner_type = 'FACULTY'
        and v_before.faculty_profile_id = public.current_faculty_profile_id() then
    null;
  else
    raise exception 'DOCUMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  update public.academic_documents
  set
    status = 'ARCHIVED',
    archived_at = now(),
    archived_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_after;

  perform public.academic_documents_write_audit(
    'ACADEMIC_DOCUMENT_ARCHIVE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ===========================================================================
-- Announcement RPCs
-- ===========================================================================
create or replace function public.create_academic_announcement(
  p_title text,
  p_body text,
  p_audience_type text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_expires_at timestamptz
)
returns public.academic_announcements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_audience text := upper(nullif(btrim(coalesce(p_audience_type, '')), ''));
  v_row public.academic_announcements;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_body is null or char_length(v_body) > 5000 then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  perform public.academic_announcements_validate_scope(
    v_inst,
    v_audience,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  );

  perform public.academic_announcements_require_mutate_auth(
    v_audience,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  );

  insert into public.academic_announcements (
    institution_id,
    title,
    body,
    audience_type,
    programme_id,
    batch_id,
    semester_id,
    section_id,
    status,
    created_by,
    updated_by,
    expires_at
  ) values (
    v_inst,
    v_title,
    v_body,
    v_audience,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id,
    'DRAFT',
    v_actor,
    v_actor,
    p_expires_at
  )
  returning * into v_row;

  perform public.academic_announcements_write_audit(
    'ACADEMIC_ANNOUNCEMENT_CREATE',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );

  return v_row;
end;
$$;

create or replace function public.update_academic_announcement_draft(
  p_id uuid,
  p_title text,
  p_body text,
  p_audience_type text,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_expires_at timestamptz
)
returns public.academic_announcements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_audience text := upper(nullif(btrim(coalesce(p_audience_type, '')), ''));
  v_before public.academic_announcements;
  v_after public.academic_announcements;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_body is null or char_length(v_body) > 5000 then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select *
    into v_before
  from public.academic_announcements a
  where a.id = p_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'ANNOUNCEMENTS_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_before.status <> 'DRAFT' then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  perform public.academic_announcements_validate_scope(
    v_inst,
    v_audience,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  );

  -- Must be allowed on both existing and new audience scope
  perform public.academic_announcements_require_mutate_auth(
    v_before.audience_type,
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id
  );
  perform public.academic_announcements_require_mutate_auth(
    v_audience,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  );

  update public.academic_announcements
  set
    title = v_title,
    body = v_body,
    audience_type = v_audience,
    programme_id = p_programme_id,
    batch_id = p_batch_id,
    semester_id = p_semester_id,
    section_id = p_section_id,
    expires_at = p_expires_at,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_after;

  perform public.academic_announcements_write_audit(
    'ACADEMIC_ANNOUNCEMENT_UPDATE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.publish_academic_announcement(p_id uuid)
returns public.academic_announcements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_before public.academic_announcements;
  v_after public.academic_announcements;
  v_event_id uuid;
  v_count integer := 0;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select *
    into v_before
  from public.academic_announcements a
  where a.id = p_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'ANNOUNCEMENTS_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_before.status <> 'DRAFT' then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  perform public.academic_announcements_require_mutate_auth(
    v_before.audience_type,
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id
  );

  update public.academic_announcements
  set
    status = 'PUBLISHED',
    published_at = now(),
    published_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_after;

  insert into public.notification_events (
    institution_id,
    event_key,
    source_entity_type,
    source_entity_id,
    actor_user_id,
    title,
    body_text,
    cta_path,
    importance,
    email_requested,
    metadata,
    status,
    recipient_count
  ) values (
    v_inst,
    'ANNOUNCEMENT_PUBLISHED',
    'ACADEMIC_ANNOUNCEMENT',
    v_after.id,
    v_actor,
    v_after.title,
    v_after.body,
    '/academics/student/announcements',
    'NORMAL',
    false,
    jsonb_build_object(
      'audience_type', v_after.audience_type,
      'programme_id', v_after.programme_id,
      'batch_id', v_after.batch_id,
      'semester_id', v_after.semester_id,
      'section_id', v_after.section_id
    ),
    'RECORDED',
    0
  )
  returning id into v_event_id;

  insert into public.notifications (
    institution_id,
    event_id,
    user_id,
    title,
    body_text,
    cta_path,
    importance
  )
  select
    v_inst,
    v_event_id,
    r.user_id,
    v_after.title,
    v_after.body,
    case
      when r.kind = 'FACULTY' then '/academics/faculty/announcements'
      else '/academics/student/announcements'
    end,
    'NORMAL'
  from public.academic_announcements_recipient_user_ids(v_after) r
  on conflict (event_id, user_id) do nothing;

  get diagnostics v_count = row_count;

  update public.notification_events
  set recipient_count = v_count,
      status = 'FANNED_OUT'
  where id = v_event_id;

  perform public.academic_announcements_write_audit(
    'ACADEMIC_ANNOUNCEMENT_PUBLISH',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.archive_academic_announcement(p_id uuid)
returns public.academic_announcements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_before public.academic_announcements;
  v_after public.academic_announcements;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'ANNOUNCEMENTS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_id is null then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  select *
    into v_before
  from public.academic_announcements a
  where a.id = p_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'ANNOUNCEMENTS_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_before.status not in ('DRAFT', 'PUBLISHED') then
    raise exception 'ANNOUNCEMENTS_VALIDATION' using errcode = 'P0001';
  end if;

  perform public.academic_announcements_require_mutate_auth(
    v_before.audience_type,
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id
  );

  update public.academic_announcements
  set
    status = 'ARCHIVED',
    archived_at = now(),
    archived_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_inst
  returning * into v_after;

  perform public.academic_announcements_write_audit(
    'ACADEMIC_ANNOUNCEMENT_ARCHIVE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ===========================================================================
-- Privileges — tables
-- ===========================================================================
revoke all on table public.academic_documents from public, anon, authenticated;
grant select on table public.academic_documents to authenticated;

revoke all on table public.academic_announcements from public, anon, authenticated;
grant select on table public.academic_announcements to authenticated;

-- ===========================================================================
-- Privileges — RPCs
-- ===========================================================================
revoke all on function public.register_academic_document(
  uuid, text, uuid, text, text, text, text, text, text, bigint
) from public, anon;
revoke all on function public.archive_academic_document(uuid)
  from public, anon;
revoke all on function public.create_academic_announcement(
  text, text, text, uuid, uuid, uuid, uuid, timestamptz
) from public, anon;
revoke all on function public.update_academic_announcement_draft(
  uuid, text, text, text, uuid, uuid, uuid, uuid, timestamptz
) from public, anon;
revoke all on function public.publish_academic_announcement(uuid)
  from public, anon;
revoke all on function public.archive_academic_announcement(uuid)
  from public, anon;

grant execute on function public.register_academic_document(
  uuid, text, uuid, text, text, text, text, text, text, bigint
) to authenticated;
grant execute on function public.archive_academic_document(uuid)
  to authenticated;
grant execute on function public.create_academic_announcement(
  text, text, text, uuid, uuid, uuid, uuid, timestamptz
) to authenticated;
grant execute on function public.update_academic_announcement_draft(
  uuid, text, text, text, uuid, uuid, uuid, uuid, timestamptz
) to authenticated;
grant execute on function public.publish_academic_announcement(uuid)
  to authenticated;
grant execute on function public.archive_academic_announcement(uuid)
  to authenticated;

-- ===========================================================================
-- RLS — academic_documents (SELECT only; mutations via RPC)
-- ===========================================================================
alter table public.academic_documents enable row level security;
alter table public.academic_documents force row level security;

create policy academic_documents_select_admin
on public.academic_documents
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_documents_select_student
on public.academic_documents
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and student_profile_id = public.current_student_profile_id()
);

create policy academic_documents_select_faculty
on public.academic_documents
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and faculty_profile_id = public.current_faculty_profile_id()
);

create policy academic_documents_select_coordinator_student
on public.academic_documents
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and owner_type = 'STUDENT'
  and exists (
    select 1
    from public.student_academic_enrolments e
    where e.student_profile_id = academic_documents.student_profile_id
      and e.institution_id = academic_documents.institution_id
      and e.status = 'ACTIVE'
      and public.coordinator_has_scope(
        e.programme_id,
        e.batch_id,
        e.semester_id,
        e.section_id
      )
  )
);

create policy academic_documents_select_coordinator_faculty
on public.academic_documents
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and owner_type = 'FACULTY'
  and exists (
    select 1
    from public.faculty_assignments a
    where a.faculty_profile_id = academic_documents.faculty_profile_id
      and a.institution_id = academic_documents.institution_id
      and a.status = 'ACTIVE'
      and public.coordinator_has_scope(
        a.programme_id,
        a.batch_id,
        a.semester_id,
        a.section_id
      )
  )
);

-- ===========================================================================
-- RLS — academic_announcements (SELECT only; mutations via RPC)
-- ===========================================================================
alter table public.academic_announcements enable row level security;
alter table public.academic_announcements force row level security;

create policy academic_announcements_select_admin
on public.academic_announcements
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_announcements_select_coordinator
on public.academic_announcements
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_announcements_coordinator_can_manage(
    audience_type,
    programme_id,
    batch_id,
    semester_id,
    section_id
  )
);

create policy academic_announcements_select_student_published
on public.academic_announcements
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and status = 'PUBLISHED'
  and public.current_student_profile_id() is not null
  and (
    audience_type in ('ALL_ACADEMICS', 'STUDENTS')
    or exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = public.current_student_profile_id()
        and e.institution_id = academic_announcements.institution_id
        and e.status = 'ACTIVE'
        and (
          (
            audience_type = 'PROGRAMME'
            and e.programme_id = academic_announcements.programme_id
          )
          or (
            audience_type = 'BATCH'
            and e.programme_id = academic_announcements.programme_id
            and e.batch_id = academic_announcements.batch_id
          )
          or (
            audience_type = 'SEMESTER'
            and e.programme_id = academic_announcements.programme_id
            and e.batch_id = academic_announcements.batch_id
            and e.semester_id = academic_announcements.semester_id
          )
          or (
            audience_type = 'SECTION'
            and e.programme_id = academic_announcements.programme_id
            and e.batch_id = academic_announcements.batch_id
            and e.semester_id = academic_announcements.semester_id
            and e.section_id = academic_announcements.section_id
          )
        )
    )
  )
);

create policy academic_announcements_select_faculty_published
on public.academic_announcements
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and status = 'PUBLISHED'
  and public.current_faculty_profile_id() is not null
  and (
    audience_type in ('ALL_ACADEMICS', 'FACULTY')
    or exists (
      select 1
      from public.faculty_assignments a
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.institution_id = academic_announcements.institution_id
        and a.status = 'ACTIVE'
        and (
          (
            audience_type = 'PROGRAMME'
            and a.programme_id = academic_announcements.programme_id
          )
          or (
            audience_type = 'BATCH'
            and a.programme_id = academic_announcements.programme_id
            and a.batch_id = academic_announcements.batch_id
          )
          or (
            audience_type = 'SEMESTER'
            and a.programme_id = academic_announcements.programme_id
            and a.batch_id = academic_announcements.batch_id
            and a.semester_id = academic_announcements.semester_id
          )
          or (
            audience_type = 'SECTION'
            and a.programme_id = academic_announcements.programme_id
            and a.batch_id = academic_announcements.batch_id
            and a.semester_id = academic_announcements.semester_id
            and a.section_id = academic_announcements.section_id
          )
        )
    )
  )
);
