-- REAL/TEST scope registry.
-- Does not classify existing operational rows.
-- Does not add restrictive policies on admissions, academics, placements, HR, finance, or storage.
-- Do not apply to Production or shared QA without owner approval and a verified backup.

create table if not exists public.data_scopes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  kind text not null,
  label text not null,
  owner_user_id uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint data_scopes_kind_check check (kind in ('REAL', 'TEST')),
  constraint data_scopes_owner_for_test check (
    (kind = 'REAL' and owner_user_id is null)
    or (kind = 'TEST' and owner_user_id is not null)
  )
);

create unique index if not exists data_scopes_one_real_per_institution
  on public.data_scopes (institution_id)
  where kind = 'REAL';

create unique index if not exists data_scopes_one_private_test_per_owner
  on public.data_scopes (institution_id, owner_user_id)
  where kind = 'TEST';

create table if not exists public.data_scope_memberships (
  scope_id uuid not null references public.data_scopes (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (scope_id, user_id)
);

alter table public.data_scopes enable row level security;
alter table public.data_scopes force row level security;
alter table public.data_scope_memberships enable row level security;
alter table public.data_scope_memberships force row level security;

-- No authenticated policies. Service-role code reads these tables.
-- Ordinary clients cannot list scopes or memberships.

comment on table public.data_scopes is
  'REAL scope is shared institutional data. Each TEST scope is private to its owner until an explicit membership is added. Operational tables are not switched to this key in this migration.';

-- Membership follows users.data_class from 20261116180000.
-- Rows whose class is still the REAL default are compatibility members, not a fresh provenance review.
-- This statement does not scan email addresses and does not update admissions, academics, or placement rows.

insert into public.data_scopes (institution_id, kind, label)
select i.id, 'REAL', 'Institutional records'
from public.institutions i
where not exists (
  select 1
  from public.data_scopes s
  where s.institution_id = i.id
    and s.kind = 'REAL'
);

insert into public.data_scope_memberships (scope_id, user_id)
select s.id, u.id
from public.users u
join public.data_scopes s
  on s.institution_id = u.institution_id
 and s.kind = 'REAL'
where coalesce(u.data_class, 'REAL') = 'REAL'
on conflict do nothing;

insert into public.data_scopes (institution_id, kind, label, owner_user_id)
select u.institution_id, 'TEST', 'Private developer workspace', u.id
from public.users u
where u.data_class = 'TEST'
  and not exists (
    select 1
    from public.data_scopes s
    where s.institution_id = u.institution_id
      and s.kind = 'TEST'
      and s.owner_user_id = u.id
  );

insert into public.data_scope_memberships (scope_id, user_id)
select s.id, s.owner_user_id
from public.data_scopes s
where s.kind = 'TEST'
  and s.owner_user_id is not null
on conflict do nothing;
