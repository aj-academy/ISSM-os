-- Placement-owned qualification facts linked to canonical student_profiles.
-- Campus ALU/MUST is a label on this row. Institution isolation stays institution_id.
-- No campus table and no separate campus key. No second student master. No academic writes.

create table public.placement_student_qualifications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  campus text,
  study_year text,
  specialization text,
  section_name text,
  tenth_percentage numeric(5,2),
  twelfth_percentage numeric(5,2),
  ug_degree text,
  ug_college text,
  ug_cgpa numeric(4,2),
  ug_percentage numeric(5,2),
  mba_semester_1 numeric(5,2),
  mba_semester_2 numeric(5,2),
  mba_semester_3 numeric(5,2),
  mba_semester_4 numeric(5,2),
  provenance text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_student_qualifications_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint placement_student_qualifications_student_uidx unique (institution_id, student_id),
  constraint placement_student_qualifications_campus_check
    check (campus is null or campus in ('ALU', 'MUST')),
  constraint placement_student_qualifications_year_check
    check (study_year is null or study_year in ('First Year', 'Second Year')),
  constraint placement_student_qualifications_specialization_check
    check (specialization is null or specialization in ('Finance', 'Marketing', 'HR', 'Systems', 'Logistics')),
  constraint placement_student_qualifications_section_check
    check (section_name is null or section_name in ('Alpha', 'Beta', 'Delta', 'Gamma', 'Epsilon')),
  constraint placement_student_qualifications_provenance_check
    check (provenance in ('ACADEMICS_FETCH', 'BULK_UPLOAD', 'MANUAL')),
  constraint placement_student_qualifications_tenth_check
    check (tenth_percentage is null or (tenth_percentage >= 0 and tenth_percentage <= 100)),
  constraint placement_student_qualifications_twelfth_check
    check (twelfth_percentage is null or (twelfth_percentage >= 0 and twelfth_percentage <= 100)),
  constraint placement_student_qualifications_ug_cgpa_check
    check (ug_cgpa is null or (ug_cgpa >= 0 and ug_cgpa <= 10)),
  constraint placement_student_qualifications_ug_percentage_check
    check (ug_percentage is null or (ug_percentage >= 0 and ug_percentage <= 100)),
  constraint placement_student_qualifications_sem1_check
    check (mba_semester_1 is null or (mba_semester_1 >= 0 and mba_semester_1 <= 100)),
  constraint placement_student_qualifications_sem2_check
    check (mba_semester_2 is null or (mba_semester_2 >= 0 and mba_semester_2 <= 100)),
  constraint placement_student_qualifications_sem3_check
    check (mba_semester_3 is null or (mba_semester_3 >= 0 and mba_semester_3 <= 100)),
  constraint placement_student_qualifications_sem4_check
    check (mba_semester_4 is null or (mba_semester_4 >= 0 and mba_semester_4 <= 100))
);

comment on table public.placement_student_qualifications is
  'Placement qualification facts for one canonical student_profiles row. Not a second student master.';

create table public.placement_student_imports (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  file_name text not null,
  file_kind text not null,
  content_hash text not null,
  status text not null,
  total_rows integer not null default 0,
  matched_count integer not null default 0,
  unmatched_count integer not null default 0,
  needs_review_count integer not null default 0,
  invalid_count integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_student_imports_kind_check check (file_kind in ('XLSX', 'CSV')),
  constraint placement_student_imports_status_check check (status in ('PREVIEW', 'IMPORTED'))
);

create unique index placement_student_imports_id_institution_uidx
  on public.placement_student_imports (id, institution_id);

create table public.placement_student_import_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.placement_student_imports (id) on delete restrict,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  row_number integer not null,
  match_status text not null,
  student_id uuid references public.student_profiles (id) on delete restrict,
  payload jsonb not null,
  constraint placement_student_import_rows_import_institution_fkey
    foreign key (import_id, institution_id)
    references public.placement_student_imports (id, institution_id)
    on delete restrict,
  constraint placement_student_import_rows_status_check
    check (match_status in ('MATCHED', 'UNMATCHED', 'NEEDS_REVIEW', 'INVALID')),
  constraint placement_student_import_rows_import_row_uidx unique (import_id, row_number)
);

revoke all on table public.placement_student_qualifications from public, anon, authenticated;
revoke all on table public.placement_student_imports from public, anon, authenticated;
revoke all on table public.placement_student_import_rows from public, anon, authenticated;
grant select, insert, update on table public.placement_student_qualifications to authenticated;
grant select, insert, update on table public.placement_student_imports to authenticated;
grant select, insert, update on table public.placement_student_import_rows to authenticated;

alter table public.placement_student_qualifications enable row level security;
alter table public.placement_student_qualifications force row level security;
alter table public.placement_student_imports enable row level security;
alter table public.placement_student_imports force row level security;
alter table public.placement_student_import_rows enable row level security;
alter table public.placement_student_import_rows force row level security;

create policy placement_student_qualifications_select_operator
on public.placement_student_qualifications
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_qualifications_insert_operator
on public.placement_student_qualifications
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_qualifications_update_operator
on public.placement_student_qualifications
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_imports_select_operator
on public.placement_student_imports
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_imports_insert_operator
on public.placement_student_imports
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_imports_update_operator
on public.placement_student_imports
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_import_rows_select_operator
on public.placement_student_import_rows
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_import_rows_insert_operator
on public.placement_student_import_rows
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_student_import_rows_update_operator
on public.placement_student_import_rows
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create or replace function public.list_placement_academic_student_identities()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', sp.id,
      'full_name', sp.full_name,
      'register_number', sp.register_number,
      'official_email', sp.official_email,
      'institution_short_name', i.short_name,
      'campus', q.campus
    ) order by sp.full_name)
    from public.student_profiles sp
    join public.institutions i on i.id = sp.institution_id
    left join public.placement_student_qualifications q
      on q.student_id = sp.id
     and q.institution_id = sp.institution_id
    where sp.institution_id = v_inst
      and sp.status = 'ACTIVE'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.fetch_placement_students_from_academics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_short text;
  v_campus text;
  v_inserted integer := 0;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    raise exception 'PLACEMENT_STUDENT_DATA_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_STUDENT_DATA_FORBIDDEN';
  end if;
  select short_name into v_short from public.institutions where id = v_inst;
  v_campus := case when upper(btrim(coalesce(v_short, ''))) in ('ALU', 'MUST')
    then upper(btrim(v_short)) else null end;

  insert into public.placement_student_qualifications (
    institution_id, student_id, campus, provenance, created_by, updated_by
  )
  select v_inst, sp.id, v_campus, 'ACADEMICS_FETCH', auth.uid(), auth.uid()
  from public.student_profiles sp
  where sp.institution_id = v_inst
    and sp.status = 'ACTIVE'
  on conflict (institution_id, student_id) do nothing;

  get diagnostics v_inserted = row_count;
  return jsonb_build_object('linked', v_inserted, 'campus', v_campus);
end;
$$;

create or replace function public.list_placement_student_dataset()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'studentId', sp.id,
      'name', sp.full_name,
      'campus', q.campus,
      'year', q.study_year,
      'specialization', q.specialization,
      'section', q.section_name,
      'tenthPercentage', q.tenth_percentage,
      'twelfthPercentage', q.twelfth_percentage,
      'ugDegree', q.ug_degree,
      'ugCollege', q.ug_college,
      'ugCgpa', q.ug_cgpa,
      'ugPercentage', q.ug_percentage,
      'mbaSemester1', q.mba_semester_1,
      'mbaSemester2', q.mba_semester_2,
      'mbaSemester3', q.mba_semester_3,
      'mbaSemester4', q.mba_semester_4
    ) order by sp.full_name)
    from public.placement_student_qualifications q
    join public.student_profiles sp
      on sp.id = q.student_id
     and sp.institution_id = q.institution_id
    where q.institution_id = v_inst
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_academic_student_identities() from public, anon;
revoke all on function public.fetch_placement_students_from_academics() from public, anon;
revoke all on function public.list_placement_student_dataset() from public, anon;
grant execute on function public.list_placement_academic_student_identities() to authenticated;
grant execute on function public.fetch_placement_students_from_academics() to authenticated;
grant execute on function public.list_placement_student_dataset() to authenticated;

comment on function public.fetch_placement_students_from_academics() is
  'Links active academic students to placement qualification rows. Does not write academic tables.';
