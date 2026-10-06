-- ISSM College OS
-- Admissions: Counsellor Discussion (R3) + Fee Discussion (R4) persistence.
-- Additive only. Does NOT alter Application / MET / Interview / Selection /
-- Offer / Confirmation / Handover tables. College-facing business journey
-- projects these rounds on top of the existing lifecycle.

-- ---------------------------------------------------------------------------
-- Authorization helpers (reuse selection staff patterns)
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_discussion_manager()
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
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'ADMISSIONS_COUNSELLOR')
      )
    );
$$;

revoke all on function public.is_admissions_discussion_manager() from public, anon;
grant execute on function public.is_admissions_discussion_manager() to authenticated;

create or replace function public.is_admissions_discussion_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_discussion_reader() from public, anon;
grant execute on function public.is_admissions_discussion_reader() to authenticated;

-- ---------------------------------------------------------------------------
-- admission_counsellor_discussions (Round 3)
-- ---------------------------------------------------------------------------
create table public.admission_counsellor_discussions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  status text not null default 'DRAFT',
  interest_level text,
  concerns text,
  recommendation text,
  next_action_notes text,
  remarks text,
  discussed_by uuid references public.users (id) on delete restrict,
  discussed_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_counsellor_discussions_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_counsellor_discussions_status_check check (
    status in ('DRAFT', 'COMPLETED')
  ),
  constraint admission_counsellor_discussions_revision_check check (revision >= 1),
  constraint admission_counsellor_discussions_completed_consistency_check check (
    (
      status = 'DRAFT'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'COMPLETED'
      and discussed_by is not null
      and discussed_at is not null
      and length(btrim(coalesce(recommendation, ''))) > 0
    )
  )
);

comment on table public.admission_counsellor_discussions is
  'Round 3 Counsellor Discussion. Separate from Selection decision. One row per application.';

create unique index admission_counsellor_discussions_id_institution_uidx
  on public.admission_counsellor_discussions (id, institution_id);
create unique index admission_counsellor_discussions_application_uidx
  on public.admission_counsellor_discussions (application_id);
create index admission_counsellor_discussions_institution_status_idx
  on public.admission_counsellor_discussions (institution_id, status);

create trigger admission_counsellor_discussions_set_updated_at
before update on public.admission_counsellor_discussions
for each row execute function public.set_updated_at();

alter table public.admission_counsellor_discussions enable row level security;
alter table public.admission_counsellor_discussions force row level security;
revoke all on table public.admission_counsellor_discussions from public, anon, authenticated;
grant select, insert, update on table public.admission_counsellor_discussions to authenticated;

create policy admission_counsellor_discussions_select_reader
  on public.admission_counsellor_discussions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_reader()
  );

create policy admission_counsellor_discussions_insert_manager
  on public.admission_counsellor_discussions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  );

create policy admission_counsellor_discussions_update_manager
  on public.admission_counsellor_discussions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_fee_discussions (Round 4)
-- ---------------------------------------------------------------------------
create table public.admission_fee_discussions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  status text not null default 'DRAFT',
  proposed_amount numeric(12, 2),
  agreed_amount numeric(12, 2),
  currency_code text not null default 'INR',
  scholarship_notes text,
  payment_plan_notes text,
  remarks text,
  discussed_by uuid references public.users (id) on delete restrict,
  discussed_at timestamptz,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_fee_discussions_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_fee_discussions_status_check check (
    status in ('DRAFT', 'COMPLETED')
  ),
  constraint admission_fee_discussions_revision_check check (revision >= 1),
  constraint admission_fee_discussions_currency_check check (
    length(btrim(currency_code)) = 3
  ),
  constraint admission_fee_discussions_amounts_check check (
    (proposed_amount is null or proposed_amount >= 0)
    and (agreed_amount is null or agreed_amount >= 0)
  ),
  constraint admission_fee_discussions_completed_consistency_check check (
    (
      status = 'DRAFT'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'COMPLETED'
      and discussed_by is not null
      and discussed_at is not null
      and agreed_amount is not null
    )
  )
);

comment on table public.admission_fee_discussions is
  'Round 4 Fee Discussion. Separate from formal Offer. One row per application.';

create unique index admission_fee_discussions_id_institution_uidx
  on public.admission_fee_discussions (id, institution_id);
create unique index admission_fee_discussions_application_uidx
  on public.admission_fee_discussions (application_id);
create index admission_fee_discussions_institution_status_idx
  on public.admission_fee_discussions (institution_id, status);

create trigger admission_fee_discussions_set_updated_at
before update on public.admission_fee_discussions
for each row execute function public.set_updated_at();

alter table public.admission_fee_discussions enable row level security;
alter table public.admission_fee_discussions force row level security;
revoke all on table public.admission_fee_discussions from public, anon, authenticated;
grant select, insert, update on table public.admission_fee_discussions to authenticated;

create policy admission_fee_discussions_select_reader
  on public.admission_fee_discussions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_reader()
  );

create policy admission_fee_discussions_insert_manager
  on public.admission_fee_discussions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  );

create policy admission_fee_discussions_update_manager
  on public.admission_fee_discussions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_discussion_manager()
  );
