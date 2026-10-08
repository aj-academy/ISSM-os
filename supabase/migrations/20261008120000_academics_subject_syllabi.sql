-- ISSM College OS
-- Academics subject syllabi persistence
-- Additive only. One active syllabus per subject. Structured units in JSONB.

create table public.academic_subject_syllabi (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  overview text,
  units jsonb not null default '[]'::jsonb,
  status text not null default 'ACTIVE',
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_subject_syllabi_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint academic_subject_syllabi_overview_len_check check (
    overview is null or char_length(overview) <= 8000
  ),
  constraint academic_subject_syllabi_units_is_array check (jsonb_typeof(units) = 'array')
);

create unique index academic_subject_syllabi_subject_active_uidx
  on public.academic_subject_syllabi (subject_id)
  where status = 'ACTIVE';

create index academic_subject_syllabi_institution_idx
  on public.academic_subject_syllabi (institution_id, status);

create trigger academic_subject_syllabi_set_updated_at
before update on public.academic_subject_syllabi
for each row execute function public.set_updated_at();

create or replace function public.assert_subject_syllabus_same_institution()
returns trigger
language plpgsql
as $$
declare
  subject_institution uuid;
begin
  select institution_id into subject_institution
  from public.subjects
  where id = new.subject_id;

  if subject_institution is null then
    raise exception 'SUBJECT_NOT_FOUND';
  end if;

  if subject_institution <> new.institution_id then
    raise exception 'SUBJECT_SYLLABUS_INSTITUTION_MISMATCH';
  end if;

  return new;
end;
$$;

create trigger academic_subject_syllabi_same_institution
before insert or update on public.academic_subject_syllabi
for each row execute function public.assert_subject_syllabus_same_institution();

revoke all on table public.academic_subject_syllabi from public, anon, authenticated;
grant select on table public.academic_subject_syllabi to authenticated;
grant insert, update on table public.academic_subject_syllabi to authenticated;

alter table public.academic_subject_syllabi enable row level security;

-- Student syllabus visibility. SECURITY DEFINER because students cannot SELECT
-- subjects under masters RLS. Returns boolean only; identity via auth.uid().
create or replace function public.student_can_read_subject_syllabus(p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.subjects s
    join public.student_academic_enrolments e
      on e.student_profile_id = public.current_student_profile_id()
     and e.status = 'ACTIVE'
     and e.institution_id = s.institution_id
     and e.programme_id = s.programme_id
     and (s.semester_id is null or e.semester_id = s.semester_id)
    where s.id = p_subject_id
      and public.current_app_user_is_active()
      and s.institution_id = public.current_app_user_institution_id()
      and public.current_student_profile_id() is not null
  );
$$;

revoke all on function public.student_can_read_subject_syllabus(uuid) from public, anon;
grant execute on function public.student_can_read_subject_syllabus(uuid) to authenticated;

comment on function public.student_can_read_subject_syllabus(uuid) is
  'SECURITY DEFINER. True when the signed-in student has an ACTIVE enrolment matching the subject programme/semester in the same institution.';

create policy academic_subject_syllabi_select_admin_or_coordinator
on public.academic_subject_syllabi for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_super_admin()
    or public.is_academic_admin()
    or public.is_faculty_coordinator()
  )
);

create policy academic_subject_syllabi_insert_admin_or_coordinator
on public.academic_subject_syllabi for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_super_admin()
    or public.is_academic_admin()
    or public.is_faculty_coordinator()
  )
);

create policy academic_subject_syllabi_update_admin_or_coordinator
on public.academic_subject_syllabi for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_super_admin()
    or public.is_academic_admin()
    or public.is_faculty_coordinator()
  )
)
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_super_admin()
    or public.is_academic_admin()
    or public.is_faculty_coordinator()
  )
);

create policy academic_subject_syllabi_select_faculty_linked
on public.academic_subject_syllabi for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.faculty_assignments a
    where a.subject_id = academic_subject_syllabi.subject_id
      and a.faculty_profile_id = public.current_faculty_profile_id()
      and a.status = 'ACTIVE'
  )
);

create policy academic_subject_syllabi_select_student_enrolled
on public.academic_subject_syllabi for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.student_can_read_subject_syllabus(subject_id)
);

create policy academic_subject_syllabi_write_super_admin
on public.academic_subject_syllabi for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

comment on table public.academic_subject_syllabi is
  'Structured subject syllabus with overview and ordered units JSON. One ACTIVE row per subject.';
