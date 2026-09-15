-- ISSM College OS
-- Phase 7 — Timetable
-- Does not modify Phase 2–6 migrations.
-- Does not create notification, email, attendance, assessment, or document tables.

-- Day of week is ISO 8601: 1 = Monday … 7 = Sunday.
-- Weekly times are institution wall-clock TIME values.
-- Specific dates are civil DATE values.
-- Audit timestamps remain timestamptz (UTC).

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  faculty_assignment_id uuid not null references public.faculty_assignments (id) on delete restrict,
  schedule_type text not null,
  day_of_week smallint,
  specific_date date,
  effective_from date,
  effective_to date,
  start_time time not null,
  end_time time not null,
  room text,
  notes text,
  status text not null default 'DRAFT',
  version integer not null default 1,
  published_at timestamptz,
  published_by uuid references public.users (id) on delete restrict,
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint timetable_entries_schedule_type_check check (schedule_type in ('WEEKLY', 'ONE_OFF')),
  constraint timetable_entries_status_check check (status in ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  constraint timetable_entries_version_check check (version >= 1),
  constraint timetable_entries_time_check check (end_time > start_time),
  constraint timetable_entries_day_of_week_check check (
    day_of_week is null or (day_of_week >= 1 and day_of_week <= 7)
  ),
  constraint timetable_entries_weekly_check check (
    schedule_type <> 'WEEKLY'
    or (
      day_of_week is not null
      and effective_from is not null
      and specific_date is null
    )
  ),
  constraint timetable_entries_one_off_check check (
    schedule_type <> 'ONE_OFF'
    or (
      specific_date is not null
      and day_of_week is null
    )
  ),
  constraint timetable_entries_effective_range_check check (
    effective_to is null or (effective_from is not null and effective_to >= effective_from)
  )
);

create index timetable_entries_institution_status_idx
  on public.timetable_entries (institution_id, status);
create index timetable_entries_assignment_idx
  on public.timetable_entries (faculty_assignment_id, status);
create index timetable_entries_weekly_idx
  on public.timetable_entries (institution_id, day_of_week, status)
  where schedule_type = 'WEEKLY';
create index timetable_entries_one_off_idx
  on public.timetable_entries (institution_id, specific_date, status)
  where schedule_type = 'ONE_OFF';

create trigger timetable_entries_set_updated_at
before update on public.timetable_entries
for each row execute function public.set_updated_at();

create table public.timetable_exceptions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  timetable_entry_id uuid not null references public.timetable_entries (id) on delete restrict,
  exception_date date not null,
  type text not null,
  new_start_time time,
  new_end_time time,
  new_room text,
  reason text,
  version integer not null default 1,
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint timetable_exceptions_type_check check (type in ('CANCELLED', 'RESCHEDULED')),
  constraint timetable_exceptions_version_check check (version >= 1),
  constraint timetable_exceptions_cancel_times_check check (
    type <> 'CANCELLED'
    or (new_start_time is null and new_end_time is null)
  ),
  constraint timetable_exceptions_reschedule_times_check check (
    type <> 'RESCHEDULED'
    or (
      new_start_time is not null
      and new_end_time is not null
      and new_end_time > new_start_time
    )
  ),
  constraint timetable_exceptions_unique unique (timetable_entry_id, exception_date)
);

create index timetable_exceptions_entry_idx
  on public.timetable_exceptions (timetable_entry_id, exception_date);
create index timetable_exceptions_institution_idx
  on public.timetable_exceptions (institution_id, exception_date);

create trigger timetable_exceptions_set_updated_at
before update on public.timetable_exceptions
for each row execute function public.set_updated_at();

-- Student visibility helper. SECURITY DEFINER because students cannot SELECT
-- faculty_assignments. Identity is always auth.uid() via current_student_profile_id().
create or replace function public.student_can_see_timetable_assignment(p_faculty_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_assignments a
    join public.student_academic_enrolments e
      on e.student_profile_id = public.current_student_profile_id()
     and e.status = 'ACTIVE'
     and e.programme_id = a.programme_id
     and e.batch_id = a.batch_id
     and e.semester_id = a.semester_id
     and e.section_id = a.section_id
    where a.id = p_faculty_assignment_id
      and public.current_app_user_is_active()
  );
$$;

-- Display names for timetable rows the caller is already allowed to see.
-- SECURITY DEFINER: students cannot join faculty_assignments / faculty_profiles.
-- Returns names only. No phone, email, user_id, or auth data.
create or replace function public.timetable_class_labels(p_entry_ids uuid[])
returns table (
  entry_id uuid,
  subject_name text,
  faculty_name text,
  programme_name text,
  batch_name text,
  semester_name text,
  section_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    sub.name,
    fp.full_name,
    p.name,
    b.name,
    sem.name,
    sec.name
  from public.timetable_entries e
  join public.faculty_assignments a on a.id = e.faculty_assignment_id
  join public.subjects sub on sub.id = a.subject_id
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.programmes p on p.id = a.programme_id
  join public.batches b on b.id = a.batch_id
  join public.semesters sem on sem.id = a.semester_id
  join public.sections sec on sec.id = a.section_id
  where e.id = any(p_entry_ids)
    and e.institution_id = public.current_app_user_institution_id()
    and public.current_app_user_is_active()
    and (
      public.is_super_admin()
      or (
        public.is_faculty_coordinator()
        and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
      or (
        e.status = 'PUBLISHED'
        and a.faculty_profile_id = public.current_faculty_profile_id()
      )
      or (
        e.status = 'PUBLISHED'
        and public.student_can_see_timetable_assignment(a.id)
      )
    )
$$;

-- Faculty/user activity for publish. SECURITY DEFINER because Coordinators
-- cannot SELECT faculty_profiles or other users after Phase 6 hardening.
create or replace function public.timetable_faculty_is_active_for_assignment(p_faculty_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_assignments a
    join public.faculty_profiles fp on fp.id = a.faculty_profile_id
    left join public.users u on u.id = fp.user_id
    where a.id = p_faculty_assignment_id
      and a.institution_id = public.current_app_user_institution_id()
      and a.status = 'ACTIVE'
      and fp.status = 'ACTIVE'
      and (u.id is null or u.status = 'ACTIVE')
      and public.current_app_user_is_active()
      and (
        public.is_super_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
        )
      )
  );
$$;

-- Recipient user IDs for Phase 8. SECURITY DEFINER: Coordinators cannot
-- SELECT faculty_profiles or other users. Returns user ids only.
create or replace function public.timetable_recipient_user_ids(p_faculty_assignment_id uuid)
returns table (
  kind text,
  user_id uuid
)
language sql
stable
security definer
set search_path = public
as $$
  with assignment as (
    select a.*
    from public.faculty_assignments a
    where a.id = p_faculty_assignment_id
      and a.institution_id = public.current_app_user_institution_id()
      and public.current_app_user_is_active()
      and (
        public.is_super_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
        )
      )
  )
  select 'FACULTY'::text, u.id
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
  union
  select distinct 'STUDENT'::text, u.id
  from assignment a
  join public.student_academic_enrolments e
    on e.status = 'ACTIVE'
   and e.programme_id = a.programme_id
   and e.batch_id = a.batch_id
   and e.semester_id = a.semester_id
   and e.section_id = a.section_id
  join public.student_profiles sp on sp.id = e.student_profile_id
  join public.users u on u.id = sp.user_id
  where u.status = 'ACTIVE'
    and sp.status = 'ACTIVE'
$$;

revoke all on function public.student_can_see_timetable_assignment(uuid) from public, anon;
revoke all on function public.timetable_class_labels(uuid[]) from public, anon;
revoke all on function public.timetable_faculty_is_active_for_assignment(uuid) from public, anon;
revoke all on function public.timetable_recipient_user_ids(uuid) from public, anon;
grant execute on function public.student_can_see_timetable_assignment(uuid) to authenticated;
grant execute on function public.timetable_class_labels(uuid[]) to authenticated;
grant execute on function public.timetable_faculty_is_active_for_assignment(uuid) to authenticated;
grant execute on function public.timetable_recipient_user_ids(uuid) to authenticated;

comment on function public.student_can_see_timetable_assignment(uuid) is
  'SECURITY DEFINER. Student may see a timetable assignment only when it matches own ACTIVE enrolment. Identity from auth.uid().';

comment on function public.timetable_class_labels(uuid[]) is
  'SECURITY DEFINER. Mapping-safe class labels for visible timetable entries. No phone/email/user_id.';

comment on function public.timetable_faculty_is_active_for_assignment(uuid) is
  'SECURITY DEFINER. True when the assignment faculty profile and account are ACTIVE. Identity from auth.uid(). No profile dump.';

comment on function public.timetable_recipient_user_ids(uuid) is
  'SECURITY DEFINER. Phase 8 recipient context. Returns ACTIVE faculty/student user ids for an in-scope assignment. No email send.';

revoke all on table public.timetable_entries from public, anon, authenticated;
revoke all on table public.timetable_exceptions from public, anon, authenticated;
grant select, insert, update on table public.timetable_entries to authenticated;
grant select, insert, update on table public.timetable_exceptions to authenticated;

alter table public.timetable_entries enable row level security;
alter table public.timetable_exceptions enable row level security;
alter table public.timetable_entries force row level security;
alter table public.timetable_exceptions force row level security;

create policy timetable_entries_select
on public.timetable_entries
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
    or (
      status = 'PUBLISHED'
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and a.faculty_profile_id = public.current_faculty_profile_id()
      )
    )
    or (
      status = 'PUBLISHED'
      and public.student_can_see_timetable_assignment(faculty_assignment_id)
    )
  )
);

create policy timetable_entries_insert
on public.timetable_entries
for insert
to authenticated
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);

create policy timetable_entries_update
on public.timetable_entries
for update
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);

create policy timetable_exceptions_select
on public.timetable_exceptions
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.timetable_entries e
    where e.id = timetable_entry_id
  )
);

create policy timetable_exceptions_insert
on public.timetable_exceptions
for insert
to authenticated
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.id = timetable_entry_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);

create policy timetable_exceptions_update
on public.timetable_exceptions
for update
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.id = timetable_entry_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    public.is_super_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.timetable_entries e
        join public.faculty_assignments a on a.id = e.faculty_assignment_id
        where e.id = timetable_entry_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);
