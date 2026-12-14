-- =============================================================================
-- ISSM-OS — DOCUMENT COMPLIANCE ROLLBACK-ONLY VALIDATION
-- Developer: NIKHILESH | QA wfjfqrhrvfxhtehipnwv | Production FORBIDDEN
-- NEXT EXECUTION after consolidated Part E PASS.
-- Single BEGIN…ROLLBACK. Zero permanent mutations.
-- Precondition: academic_document_* tables must NOT already exist on QA.
-- Post-ROLLBACK: independent live check that nothing remained + explicit PASS row.
-- Does NOT rely on session GUCs surviving ROLLBACK.
-- =============================================================================
begin;

do $$
begin
  if to_regclass('public.academic_document_requirements') is not null
     or to_regclass('public.academic_document_submissions') is not null then
    raise exception 'DOCUMENT_COMPLIANCE_VALIDATION_ABORT: tables already exist on QA; use permanent path carefully';
  end if;
end $$;

-- === migration 20261023090000 ===
-- ISSM College OS
-- E4: Student Document Compliance (requirements, submissions, review events).
-- Additive / backward-compatible. Preserves academic_documents repository.
-- Does NOT touch Admissions document tables or admission-documents bucket.
-- Class Teacher review is intentionally NOT granted.

-- ===========================================================================
-- Helpers
-- ===========================================================================
create or replace function public.academic_compliance_actor_role()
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

revoke all on function public.academic_compliance_actor_role()
  from public, anon, authenticated;

create or replace function public.academic_compliance_write_audit(
  p_action text,
  p_entity_type text,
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
  v_role := public.academic_compliance_actor_role();
  if v_role is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    p_entity_type,
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_compliance_write_audit(text, text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- Coordinator may review a student when scoped to their ACTIVE enrolment.
create or replace function public.academic_compliance_coordinator_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_faculty_coordinator()
    and exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = p_student_profile_id
        and e.institution_id = public.current_app_user_institution_id()
        and e.status = 'ACTIVE'
        and public.coordinator_has_scope(
          e.programme_id,
          e.batch_id,
          e.semester_id,
          e.section_id
        )
        and public.academic_enrolment_section_campus_visible(e.section_id)
    );
$$;

revoke all on function public.academic_compliance_coordinator_can_review_student(uuid)
  from public, anon, authenticated;

create or replace function public.academic_compliance_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and (
      public.is_academic_admin()
      or public.academic_compliance_coordinator_can_review_student(p_student_profile_id)
    );
$$;

revoke all on function public.academic_compliance_can_review_student(uuid)
  from public, anon;
grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

-- ===========================================================================
-- academic_document_requirements
-- ===========================================================================
create table public.academic_document_requirements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  title text not null,
  description text,
  category text not null,
  requirement_level text not null default 'REQUIRED',
  campus_id uuid references public.campuses (id) on delete restrict,
  programme_id uuid references public.programmes (id) on delete restrict,
  academic_year_id uuid references public.academic_years (id) on delete restrict,
  batch_id uuid references public.batches (id) on delete restrict,
  semester_id uuid references public.semesters (id) on delete restrict,
  section_id uuid references public.sections (id) on delete restrict,
  due_at timestamptz,
  allowed_mime_types text[] not null default array['application/pdf', 'image/jpeg', 'image/png'],
  max_file_size_bytes integer not null default 5242880,
  status text not null default 'ACTIVE',
  display_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  deactivated_at timestamptz,
  deactivated_by uuid references public.users (id) on delete restrict,
  constraint academic_document_requirements_title_check check (
    length(btrim(title)) > 0 and char_length(title) <= 200
  ),
  constraint academic_document_requirements_description_check check (
    description is null or char_length(description) <= 2000
  ),
  constraint academic_document_requirements_category_check check (
    category in (
      'STUDENT_CERTIFICATE',
      'STUDENT_ACADEMIC_RECORD',
      'STUDENT_SUPPORTING_FILE',
      'STUDENT_INSTITUTIONAL'
    )
  ),
  constraint academic_document_requirements_level_check check (
    requirement_level in ('REQUIRED', 'OPTIONAL')
  ),
  constraint academic_document_requirements_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint academic_document_requirements_mime_check check (
    cardinality(allowed_mime_types) > 0
    and allowed_mime_types <@ array['application/pdf', 'image/jpeg', 'image/png']::text[]
  ),
  constraint academic_document_requirements_size_check check (
    max_file_size_bytes >= 1 and max_file_size_bytes <= 5242880
  ),
  constraint academic_document_requirements_display_order_check check (display_order >= 0),
  constraint academic_document_requirements_inactive_fields_check check (
    (status = 'ACTIVE' and deactivated_at is null and deactivated_by is null)
    or (status = 'INACTIVE' and deactivated_at is not null and deactivated_by is not null)
  )
);

comment on table public.academic_document_requirements is
  'E4 Academics student document requirements. Soft deactivate only. Null scope = broader match.';

create unique index academic_document_requirements_id_institution_uidx
  on public.academic_document_requirements (id, institution_id);
create index academic_document_requirements_institution_status_idx
  on public.academic_document_requirements (institution_id, status, display_order);
create index academic_document_requirements_scope_idx
  on public.academic_document_requirements (
    institution_id, campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id
  );

create trigger academic_document_requirements_set_updated_at
before update on public.academic_document_requirements
for each row execute function public.set_updated_at();

-- Requirement matches a student's ACTIVE enrolment (null scope fields = any).
create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_document_requirements r
    join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (r.campus_id is null or r.campus_id = sec.campus_id)
      and (r.programme_id is null or r.programme_id = e.programme_id)
      and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
      and (r.batch_id is null or r.batch_id = e.batch_id)
      and (r.semester_id is null or r.semester_id = e.semester_id)
      and (r.section_id is null or r.section_id = e.section_id)
  );
$$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

alter table public.academic_document_requirements enable row level security;
alter table public.academic_document_requirements force row level security;
revoke all on table public.academic_document_requirements from public, anon, authenticated;
grant select on table public.academic_document_requirements to authenticated;

create policy academic_document_requirements_select_admin
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_requirements_select_coordinator
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_faculty_coordinator()
    and status = 'ACTIVE'
  );

create policy academic_document_requirements_select_student
  on public.academic_document_requirements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.current_student_profile_id() is not null
    and status = 'ACTIVE'
    and public.academic_document_requirement_matches_student(
      id,
      public.current_student_profile_id()
    )
  );

-- ===========================================================================
-- academic_document_submissions
-- ===========================================================================
create table public.academic_document_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  requirement_id uuid not null references public.academic_document_requirements (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  version integer not null default 1,
  is_current boolean not null default true,
  status text not null default 'UPLOADED',
  storage_path text not null,
  original_file_name text not null,
  mime_type text not null,
  file_size_bytes integer not null,
  review_reason text,
  uploaded_by uuid not null references public.users (id) on delete restrict,
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_document_submissions_requirement_institution_fkey
    foreign key (requirement_id, institution_id)
    references public.academic_document_requirements (id, institution_id)
    on delete restrict,
  constraint academic_document_submissions_student_institution_fkey
    foreign key (student_profile_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint academic_document_submissions_status_check check (
    status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  ),
  constraint academic_document_submissions_version_check check (version >= 1),
  constraint academic_document_submissions_size_check check (
    file_size_bytes > 0 and file_size_bytes <= 5242880
  ),
  constraint academic_document_submissions_mime_check check (
    mime_type in ('application/pdf', 'image/jpeg', 'image/png')
  ),
  constraint academic_document_submissions_path_not_blank check (length(btrim(storage_path)) > 0),
  constraint academic_document_submissions_name_check check (
    length(btrim(original_file_name)) > 0
    and char_length(original_file_name) <= 255
    and position('/' in original_file_name) = 0
  ),
  constraint academic_document_submissions_reason_check check (
    (
      status in ('REJECTED', 'CORRECTION_REQUIRED')
      and length(btrim(coalesce(review_reason, ''))) > 0
    )
    or (status not in ('REJECTED', 'CORRECTION_REQUIRED'))
  ),
  constraint academic_document_submissions_verified_check check (
    (status = 'VERIFIED' and reviewed_at is not null and reviewed_by is not null)
    or (status is distinct from 'VERIFIED')
  )
);

comment on table public.academic_document_submissions is
  'E4 versioned student compliance submissions in private academic-documents bucket.';

create unique index academic_document_submissions_id_institution_uidx
  on public.academic_document_submissions (id, institution_id);
create unique index academic_document_submissions_current_uidx
  on public.academic_document_submissions (requirement_id, student_profile_id)
  where is_current = true;
create unique index academic_document_submissions_version_uidx
  on public.academic_document_submissions (requirement_id, student_profile_id, version);
create unique index academic_document_submissions_storage_path_uidx
  on public.academic_document_submissions (storage_path);
create index academic_document_submissions_queue_idx
  on public.academic_document_submissions (institution_id, status, is_current, uploaded_at);
create index academic_document_submissions_student_idx
  on public.academic_document_submissions (student_profile_id, is_current);

create trigger academic_document_submissions_set_updated_at
before update on public.academic_document_submissions
for each row execute function public.set_updated_at();

alter table public.academic_document_submissions enable row level security;
alter table public.academic_document_submissions force row level security;
revoke all on table public.academic_document_submissions from public, anon, authenticated;
grant select on table public.academic_document_submissions to authenticated;

create policy academic_document_submissions_select_admin
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_submissions_select_coordinator
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.academic_compliance_coordinator_can_review_student(student_profile_id)
  );

create policy academic_document_submissions_select_student
  on public.academic_document_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and student_profile_id = public.current_student_profile_id()
  );

-- ===========================================================================
-- academic_document_review_events (append-only)
-- ===========================================================================
create table public.academic_document_review_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  submission_id uuid not null references public.academic_document_submissions (id) on delete restrict,
  from_status text,
  to_status text not null,
  reason text,
  actor_user_id uuid not null references public.users (id) on delete restrict,
  actor_role text,
  created_at timestamptz not null default now(),
  constraint academic_document_review_events_submission_institution_fkey
    foreign key (submission_id, institution_id)
    references public.academic_document_submissions (id, institution_id)
    on delete restrict,
  constraint academic_document_review_events_to_status_check check (
    to_status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  ),
  constraint academic_document_review_events_from_status_check check (
    from_status is null
    or from_status in (
      'UPLOADED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'CORRECTION_REQUIRED'
    )
  )
);

comment on table public.academic_document_review_events is
  'Append-only E4 compliance review history. No authenticated updates/deletes.';

create index academic_document_review_events_submission_idx
  on public.academic_document_review_events (submission_id, created_at desc);
create index academic_document_review_events_institution_idx
  on public.academic_document_review_events (institution_id, created_at desc);

alter table public.academic_document_review_events enable row level security;
alter table public.academic_document_review_events force row level security;
revoke all on table public.academic_document_review_events from public, anon, authenticated;
grant select on table public.academic_document_review_events to authenticated;

create policy academic_document_review_events_select_admin
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_academic_admin()
  );

create policy academic_document_review_events_select_coordinator
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.academic_document_submissions s
      where s.id = submission_id
        and s.institution_id = institution_id
        and public.academic_compliance_coordinator_can_review_student(s.student_profile_id)
    )
  );

create policy academic_document_review_events_select_student
  on public.academic_document_review_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.academic_document_submissions s
      where s.id = submission_id
        and s.institution_id = institution_id
        and s.student_profile_id = public.current_student_profile_id()
    )
  );

-- ===========================================================================
-- Storage path helpers + hardened access (submissions namespace)
-- ===========================================================================
create or replace function public.academic_documents_storage_path_kind(object_name text)
returns text
language sql
immutable
as $$
  select case
    when split_part(object_name, '/', 2) = 'submissions' then 'SUBMISSION'
    when split_part(object_name, '/', 2) in ('STUDENT', 'FACULTY') then 'REPOSITORY'
    else 'UNKNOWN'
  end;
$$;

revoke all on function public.academic_documents_storage_path_kind(text)
  from public, anon;
grant execute on function public.academic_documents_storage_path_kind(text) to authenticated;

create or replace function public.academic_documents_storage_submission_requirement_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 3), '')::uuid;
$$;

create or replace function public.academic_documents_storage_submission_student_id(object_name text)
returns uuid
language sql
immutable
as $$
  select nullif(split_part(object_name, '/', 4), '')::uuid;
$$;

revoke all on function public.academic_documents_storage_submission_requirement_id(text)
  from public, anon;
revoke all on function public.academic_documents_storage_submission_student_id(text)
  from public, anon;
grant execute on function public.academic_documents_storage_submission_requirement_id(text)
  to authenticated;
grant execute on function public.academic_documents_storage_submission_student_id(text)
  to authenticated;

-- Replace repository storage access: tighten coordinator to scoped owner access.
-- Submissions: admin OR owning student OR scoped coordinator reviewer.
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
      case public.academic_documents_storage_path_kind(object_name)
        when 'SUBMISSION' then (
          public.is_academic_admin()
          or public.academic_documents_storage_submission_student_id(object_name)
            = public.current_student_profile_id()
          or public.academic_compliance_can_review_student(
            public.academic_documents_storage_submission_student_id(object_name)
          )
        )
        when 'REPOSITORY' then (
          public.is_academic_admin()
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
          or public.academic_documents_coordinator_can_access_owner(
            public.academic_documents_storage_owner_type(object_name),
            public.academic_documents_storage_owner_profile_id(object_name)
          )
        )
        else false
      end
    );
$$;

revoke all on function public.academic_documents_storage_can_access(text)
  from public, anon;
grant execute on function public.academic_documents_storage_can_access(text) to authenticated;

-- ===========================================================================
-- RPCs
-- ===========================================================================
create or replace function public.upsert_academic_document_requirement(
  p_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_requirement_level text,
  p_campus_id uuid,
  p_programme_id uuid,
  p_academic_year_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_due_at timestamptz,
  p_allowed_mime_types text[],
  p_max_file_size_bytes integer,
  p_display_order integer
)
returns public.academic_document_requirements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_category text := upper(nullif(btrim(coalesce(p_category, '')), ''));
  v_level text := upper(nullif(btrim(coalesce(p_requirement_level, '')), ''));
  v_mimes text[] := coalesce(p_allowed_mime_types, array['application/pdf', 'image/jpeg', 'image/png']);
  v_size integer := coalesce(p_max_file_size_bytes, 5242880);
  v_order integer := coalesce(p_display_order, 100);
  v_before public.academic_document_requirements%rowtype;
  v_row public.academic_document_requirements%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_description is not null and char_length(v_description) > 2000 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_category is null or v_category not in (
    'STUDENT_CERTIFICATE',
    'STUDENT_ACADEMIC_RECORD',
    'STUDENT_SUPPORTING_FILE',
    'STUDENT_INSTITUTIONAL'
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_level is null or v_level not in ('REQUIRED', 'OPTIONAL') then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if cardinality(v_mimes) = 0 or not (v_mimes <@ array['application/pdf', 'image/jpeg', 'image/png']::text[]) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_size < 1 or v_size > 5242880 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_order < 0 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  if p_campus_id is not null and not exists (
    select 1 from public.campuses c where c.id = p_campus_id and c.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_programme_id is not null and not exists (
    select 1 from public.programmes p where p.id = p_programme_id and p.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_academic_year_id is not null and not exists (
    select 1 from public.academic_years y where y.id = p_academic_year_id and y.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_batch_id is not null and not exists (
    select 1 from public.batches b
    where b.id = p_batch_id and b.institution_id = v_inst
      and (p_programme_id is null or b.programme_id = p_programme_id)
      and (p_academic_year_id is null or b.academic_year_id = p_academic_year_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_semester_id is not null and not exists (
    select 1 from public.semesters s
    where s.id = p_semester_id and s.institution_id = v_inst
      and (p_programme_id is null or s.programme_id = p_programme_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_section_id is not null and not exists (
    select 1 from public.sections sec
    where sec.id = p_section_id and sec.institution_id = v_inst
      and (p_batch_id is null or sec.batch_id = p_batch_id)
      and (p_semester_id is null or sec.semester_id = p_semester_id)
      and (p_campus_id is null or sec.campus_id = p_campus_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into public.academic_document_requirements (
      institution_id, title, description, category, requirement_level,
      campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id,
      due_at, allowed_mime_types, max_file_size_bytes, display_order,
      status, created_by, updated_by
    ) values (
      v_inst, v_title, v_description, v_category, v_level,
      p_campus_id, p_programme_id, p_academic_year_id, p_batch_id, p_semester_id, p_section_id,
      p_due_at, v_mimes, v_size, v_order,
      'ACTIVE', v_actor, v_actor
    )
    returning * into v_row;

    perform public.academic_compliance_write_audit(
      'ACADEMIC_DOCUMENT_REQUIREMENT_CREATED',
      'ACADEMIC_DOCUMENT_REQUIREMENT',
      v_row.id,
      null,
      to_jsonb(v_row),
      null
    );
    return v_row;
  end if;

  select * into v_before
  from public.academic_document_requirements
  where id = p_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'ACTIVE' then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  update public.academic_document_requirements
  set title = v_title,
      description = v_description,
      category = v_category,
      requirement_level = v_level,
      campus_id = p_campus_id,
      programme_id = p_programme_id,
      academic_year_id = p_academic_year_id,
      batch_id = p_batch_id,
      semester_id = p_semester_id,
      section_id = p_section_id,
      due_at = p_due_at,
      allowed_mime_types = v_mimes,
      max_file_size_bytes = v_size,
      display_order = v_order,
      updated_by = v_actor
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_REQUIREMENT_UPDATED',
    'ACADEMIC_DOCUMENT_REQUIREMENT',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer
) from public, anon;
grant execute on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer
) to authenticated;

create or replace function public.deactivate_academic_document_requirement(p_id uuid)
returns public.academic_document_requirements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_before public.academic_document_requirements%rowtype;
  v_row public.academic_document_requirements%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_document_requirements
  where id = p_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status = 'INACTIVE' then
    return v_before;
  end if;

  update public.academic_document_requirements
  set status = 'INACTIVE',
      deactivated_at = now(),
      deactivated_by = v_actor,
      updated_by = v_actor
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_REQUIREMENT_DEACTIVATED',
    'ACADEMIC_DOCUMENT_REQUIREMENT',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.deactivate_academic_document_requirement(uuid)
  from public, anon;
grant execute on function public.deactivate_academic_document_requirement(uuid)
  to authenticated;

create or replace function public.register_academic_document_submission(
  p_id uuid,
  p_requirement_id uuid,
  p_storage_path text,
  p_original_file_name text,
  p_mime_type text,
  p_file_size_bytes integer
)
returns public.academic_document_submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_student uuid := public.current_student_profile_id();
  v_req public.academic_document_requirements%rowtype;
  v_current public.academic_document_submissions%rowtype;
  v_next_version integer := 1;
  v_path text := nullif(btrim(coalesce(p_storage_path, '')), '');
  v_file_name text := nullif(btrim(coalesce(p_original_file_name, '')), '');
  v_mime text := nullif(btrim(coalesce(p_mime_type, '')), '');
  v_expected text;
  v_row public.academic_document_submissions%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_student is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_id is null or p_requirement_id is null then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_req
  from public.academic_document_requirements
  where id = p_requirement_id and institution_id = v_inst
  for share;
  if not found or v_req.status <> 'ACTIVE' then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.academic_document_requirement_matches_student(v_req.id, v_student) then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_file_name is null
     or char_length(v_file_name) > 255
     or position('/' in v_file_name) > 0 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_mime is null or not (v_mime = any (v_req.allowed_mime_types)) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > v_req.max_file_size_bytes then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_current
  from public.academic_document_submissions
  where requirement_id = p_requirement_id
    and student_profile_id = v_student
    and is_current = true
  for update;

  if found then
    if v_current.status in ('UPLOADED', 'UNDER_REVIEW') then
      raise exception 'COMPLIANCE_CONFLICT' using errcode = 'P0001';
    end if;
    if v_current.status = 'VERIFIED' then
      raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
    end if;
    v_next_version := v_current.version + 1;
    update public.academic_document_submissions
    set is_current = false
    where id = v_current.id;
  end if;

  v_expected :=
    v_inst::text || '/submissions/' || p_requirement_id::text || '/' || v_student::text
    || '/' || p_id::text || '/v' || v_next_version::text || '/' || v_file_name;

  if v_path is distinct from v_expected then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  insert into public.academic_document_submissions (
    id, institution_id, requirement_id, student_profile_id,
    version, is_current, status, storage_path, original_file_name,
    mime_type, file_size_bytes, uploaded_by, uploaded_at
  ) values (
    p_id, v_inst, p_requirement_id, v_student,
    v_next_version, true, 'UPLOADED', v_path, v_file_name,
    v_mime, p_file_size_bytes, v_actor, now()
  )
  returning * into v_row;

  insert into public.academic_document_review_events (
    institution_id, submission_id, from_status, to_status, reason, actor_user_id, actor_role
  ) values (
    v_inst, v_row.id, null, 'UPLOADED', null, v_actor, 'STUDENT'
  );

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_SUBMISSION_UPLOADED',
    'ACADEMIC_DOCUMENT_SUBMISSION',
    v_row.id,
    case when v_current.id is null then null else to_jsonb(v_current) end,
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$$;

revoke all on function public.register_academic_document_submission(
  uuid, uuid, text, text, text, integer
) from public, anon;
grant execute on function public.register_academic_document_submission(
  uuid, uuid, text, text, text, integer
) to authenticated;

create or replace function public.transition_academic_document_submission(
  p_submission_id uuid,
  p_to_status text,
  p_reason text,
  p_expected_version integer
)
returns public.academic_document_submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_to text := upper(nullif(btrim(coalesce(p_to_status, '')), ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before public.academic_document_submissions%rowtype;
  v_row public.academic_document_submissions%rowtype;
  v_allowed boolean := false;
  v_role text;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_document_submissions
  where id = p_submission_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_before.is_current then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_expected_version is null or v_before.version is distinct from p_expected_version then
    raise exception 'COMPLIANCE_CONFLICT' using errcode = 'P0001';
  end if;
  if not public.academic_compliance_can_review_student(v_before.student_profile_id) then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_to = 'UNDER_REVIEW' and v_before.status = 'UPLOADED' then
    v_allowed := true;
  elsif v_to = 'VERIFIED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  elsif v_to = 'REJECTED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  elsif v_to = 'CORRECTION_REQUIRED' and v_before.status in ('UPLOADED', 'UNDER_REVIEW') then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_to in ('REJECTED', 'CORRECTION_REQUIRED') and v_reason is null then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  v_role := public.academic_compliance_actor_role();

  update public.academic_document_submissions
  set status = v_to,
      review_reason = case
        when v_to in ('REJECTED', 'CORRECTION_REQUIRED') then v_reason
        else null
      end,
      reviewed_by = v_actor,
      reviewed_at = now()
  where id = p_submission_id and institution_id = v_inst
  returning * into v_row;

  insert into public.academic_document_review_events (
    institution_id, submission_id, from_status, to_status, reason, actor_user_id, actor_role
  ) values (
    v_inst, v_row.id, v_before.status, v_to, v_reason, v_actor, v_role
  );

  perform public.academic_compliance_write_audit(
    case
      when v_to = 'VERIFIED' then 'ACADEMIC_DOCUMENT_SUBMISSION_VERIFIED'
      when v_to = 'REJECTED' then 'ACADEMIC_DOCUMENT_SUBMISSION_REJECTED'
      when v_to = 'CORRECTION_REQUIRED' then 'ACADEMIC_DOCUMENT_SUBMISSION_CORRECTION_REQUIRED'
      else 'ACADEMIC_DOCUMENT_SUBMISSION_UNDER_REVIEW'
    end,
    'ACADEMIC_DOCUMENT_SUBMISSION',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    v_reason
  );
  return v_row;
end;
$$;

revoke all on function public.transition_academic_document_submission(uuid, text, text, integer)
  from public, anon;
grant execute on function public.transition_academic_document_submission(uuid, text, text, integer)
  to authenticated;


-- === migration 20261023091500 ===
-- E4 follow-up: prevent RLS recursion when student SELECT policies call
-- academic_document_requirement_matches_student (FORCE RLS + SECURITY DEFINER).

create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return exists (
    select 1
    from public.academic_document_requirements r
    join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (r.campus_id is null or r.campus_id = sec.campus_id)
      and (r.programme_id is null or r.programme_id = e.programme_id)
      and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
      and (r.batch_id is null or r.batch_id = e.batch_id)
      and (r.semester_id is null or r.semester_id = e.semester_id)
      and (r.section_id is null or r.section_id = e.section_id)
  );
end;
$$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

-- Same hardening for coordinator review helper (reads enrolments/sections under FORCE RLS).
create or replace function public.academic_compliance_coordinator_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return
    public.is_faculty_coordinator()
    and exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = p_student_profile_id
        and e.institution_id = public.current_app_user_institution_id()
        and e.status = 'ACTIVE'
        and public.coordinator_has_scope(
          e.programme_id,
          e.batch_id,
          e.semester_id,
          e.section_id
        )
        and public.academic_enrolment_section_campus_visible(e.section_id)
    );
end;
$$;

revoke all on function public.academic_compliance_coordinator_can_review_student(uuid)
  from public, anon;
grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;
grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;


-- === migration 20261023093000 ===
-- E4: restore EXECUTE grants on compliance helpers for authenticated clients.

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

notify pgrst, 'reload schema';


-- Re-apply operational scope guard for academic_document_submissions (from 20261116220000 pattern)
do $$
declare
  tbl text := 'academic_document_submissions';
begin
  if to_regclass('public.' || tbl) is null then
    raise exception 'DOCUMENT_COMPLIANCE_FAIL: submissions table missing';
  end if;
  execute format(
    'alter table public.%I add column if not exists scope_id uuid references public.data_scopes (id)',
    tbl
  );
  execute format(
    'create index if not exists %I on public.%I (scope_id) where scope_id is not null',
    left(tbl || '_data_scope_idx', 63),
    tbl
  );
  execute format('drop trigger if exists %I on public.%I', left(tbl || '_scope_assign_guard', 63), tbl);
  execute format(
    'create trigger %I before insert or update or delete on public.%I for each row execute function public.operational_row_assign_and_guard_scope()',
    left(tbl || '_scope_assign_guard', 63),
    tbl
  );
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = tbl and c.relrowsecurity
  ) then
    execute format('drop policy if exists %I on public.%I', left(tbl || '_scope_guard', 63), tbl);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.operational_scope_visible(scope_id)) with check (public.operational_scope_visible(scope_id))',
      left(tbl || '_scope_guard', 63),
      tbl
    );
  end if;
end $$;


do $$
declare
  v_cnt integer;
begin
  if to_regclass('public.academic_document_requirements') is null
     or to_regclass('public.academic_document_submissions') is null
     or to_regclass('public.academic_document_review_events') is null then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: core tables missing';
  end if;

  if to_regprocedure('public.academic_documents_storage_can_access(text)') is null then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: storage access helper missing';
  end if;

  select count(*) into v_cnt
  from pg_policies
  where schemaname = 'public' and tablename = 'academic_document_submissions';
  if v_cnt <= 0 then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: submissions policies missing';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_document_submissions'
      and policyname = 'academic_document_submissions_scope_guard'
  ) then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: submissions scope_guard policy missing';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'academic_documents_storage%'
  ) then
    raise exception 'DOCUMENT_COMPLIANCE_ASSERT_FAIL: academic-documents storage policies missing';
  end if;

  raise notice 'DOCUMENT_COMPLIANCE_ASSERTIONS_OK (developer=NIKHILESH)';
end $$;


rollback;

-- =============================================================================
-- POST-ROLLBACK INDEPENDENT LIVE VERIFY (outside tx; no GUC dependency)
-- Confirms Document Compliance objects unique to this migration did not survive
-- ROLLBACK. Does NOT treat permanently installed repository storage helpers
-- (academic_documents_storage_can_access / storage policies) as residue.
-- =============================================================================
do $$
declare
  v_req boolean;
  v_sub boolean;
  v_evt boolean;
  v_role_fn boolean;
  v_audit_fn boolean;
  v_coord_fn boolean;
  v_review_fn boolean;
  v_path_kind_fn boolean;
  v_sub_req_fn boolean;
  v_sub_stu_fn boolean;
begin
  v_req := to_regclass('public.academic_document_requirements') is not null;
  v_sub := to_regclass('public.academic_document_submissions') is not null;
  v_evt := to_regclass('public.academic_document_review_events') is not null;
  v_role_fn := to_regprocedure('public.academic_compliance_actor_role()') is not null;
  v_audit_fn := to_regprocedure(
    'public.academic_compliance_write_audit(text,text,uuid,jsonb,jsonb,text)'
  ) is not null;
  v_coord_fn := to_regprocedure(
    'public.academic_compliance_coordinator_can_review_student(uuid)'
  ) is not null;
  v_review_fn := to_regprocedure(
    'public.academic_compliance_can_review_student(uuid)'
  ) is not null;
  v_path_kind_fn := to_regprocedure(
    'public.academic_documents_storage_path_kind(text)'
  ) is not null;
  v_sub_req_fn := to_regprocedure(
    'public.academic_documents_storage_submission_requirement_id(text)'
  ) is not null;
  v_sub_stu_fn := to_regprocedure(
    'public.academic_documents_storage_submission_student_id(text)'
  ) is not null;

  raise notice 'DOC_POST_ROLLBACK tables_present req=% sub=% evt=%', v_req, v_sub, v_evt;
  raise notice 'DOC_POST_ROLLBACK compliance_helpers role=% audit=% coord=% review=%',
    v_role_fn, v_audit_fn, v_coord_fn, v_review_fn;
  raise notice 'DOC_POST_ROLLBACK compliance_storage_helpers path_kind=% sub_req=% sub_stu=%',
    v_path_kind_fn, v_sub_req_fn, v_sub_stu_fn;

  if v_req or v_sub or v_evt then
    raise exception 'DOCUMENT_COMPLIANCE_POST_ROLLBACK_FAIL: document tables still present after ROLLBACK';
  end if;
  if v_role_fn or v_audit_fn or v_coord_fn or v_review_fn then
    raise exception 'DOCUMENT_COMPLIANCE_POST_ROLLBACK_FAIL: temporary compliance helpers still present after ROLLBACK';
  end if;
  if v_path_kind_fn or v_sub_req_fn or v_sub_stu_fn then
    raise exception 'DOCUMENT_COMPLIANCE_POST_ROLLBACK_FAIL: temporary compliance storage path helpers still present after ROLLBACK';
  end if;

  raise notice 'DOCUMENT_COMPLIANCE_POST_ROLLBACK_OK clean (developer=NIKHILESH)';
end $$;

-- Explicit success row for Supabase SQL Editor result grid.
select
  'DOCUMENT_COMPLIANCE_ROLLBACK_VALIDATION_PASS' as result,
  'NIKHILESH' as developer,
  'wfjfqrhrvfxhtehipnwv' as qa_project,
  now() as verified_at;
