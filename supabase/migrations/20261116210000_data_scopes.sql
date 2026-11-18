-- REAL/TEST scope registry.
-- Does not classify existing operational rows.
-- Does not add restrictive policies on admissions, academics, placements, HR, finance, or storage.
-- Do not apply to Production or shared QA without owner approval and a verified backup.

do $$
begin
  if to_regprocedure('public.current_app_user_data_class()') is null then
    raise exception '20261116210000 requires 20261116180000 and 20261116190000';
  end if;
end $$;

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

revoke insert, update, delete on table public.data_scopes from public, anon, authenticated;
revoke insert, update, delete on table public.data_scope_memberships from public, anon, authenticated;
grant select on table public.data_scopes to authenticated;
grant select on table public.data_scope_memberships to authenticated;

-- Non-recursive SELECT policies for FORCE RLS safety.
-- data_scopes policy does not reference data_scope_memberships, and
-- data_scope_memberships policy does not reference data_scopes.
drop policy if exists data_scopes_select_visible on public.data_scopes;
create policy data_scopes_select_visible
on public.data_scopes
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_global_super_admin()
    or owner_user_id = auth.uid()
    or (
      kind = 'REAL'
      and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
    )
  )
);

drop policy if exists data_scope_memberships_select_own_or_gsa on public.data_scope_memberships;
create policy data_scope_memberships_select_own_or_gsa
on public.data_scope_memberships
for select
to authenticated
using (
  public.current_app_user_is_active()
  and (
    user_id = auth.uid()
    or (
      public.is_global_super_admin()
      and exists (
        select 1
        from public.users target_user
        where target_user.id = data_scope_memberships.user_id
          and target_user.institution_id = public.current_app_user_institution_id()
      )
    )
  )
);

comment on table public.data_scopes is
  'REAL scope is shared institutional data. Each TEST scope is private to its owner until an explicit membership is added. Operational tables are not switched to this key in this migration.';

-- Membership follows verified users.data_class from 20261116180000.
-- UNKNOWN accounts are NOT enrolled into confirmed REAL or TEST scope memberships until verified.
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
where u.data_class = 'REAL'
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

-- Keep scope registry and memberships synchronized when users are classified after migration.
create or replace function public.sync_user_data_scope_membership()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_real_scope uuid;
  v_test_scope uuid;
begin
  if new.data_class = 'REAL' then
    insert into public.data_scopes (institution_id, kind, label)
    select new.institution_id, 'REAL', 'Institutional records'
    where not exists (
      select 1
      from public.data_scopes s
      where s.institution_id = new.institution_id
        and s.kind = 'REAL'
    );

    select s.id into v_real_scope
    from public.data_scopes s
    where s.institution_id = new.institution_id
      and s.kind = 'REAL'
    limit 1;

    delete from public.data_scope_memberships m
    using public.data_scopes s
    where m.scope_id = s.id
      and m.user_id = new.id
      and (s.kind <> 'REAL' or s.institution_id <> new.institution_id);

    if v_real_scope is not null then
      insert into public.data_scope_memberships (scope_id, user_id)
      values (v_real_scope, new.id)
      on conflict do nothing;
    end if;
  elsif new.data_class = 'TEST' then
    insert into public.data_scopes (institution_id, kind, label, owner_user_id)
    select new.institution_id, 'TEST', 'Private developer workspace', new.id
    where not exists (
      select 1
      from public.data_scopes s
      where s.institution_id = new.institution_id
        and s.kind = 'TEST'
        and s.owner_user_id = new.id
    );

    select s.id into v_test_scope
    from public.data_scopes s
    where s.institution_id = new.institution_id
      and s.kind = 'TEST'
      and s.owner_user_id = new.id
    limit 1;

    delete from public.data_scope_memberships m
    using public.data_scopes s
    where m.scope_id = s.id
      and m.user_id = new.id
      and (s.kind = 'REAL' or s.institution_id <> new.institution_id);

    if v_test_scope is not null then
      insert into public.data_scope_memberships (scope_id, user_id)
      values (v_test_scope, new.id)
      on conflict do nothing;
    end if;
  else
    -- UNKNOWN accounts are not automatically enrolled in confirmed REAL or TEST scopes.
    delete from public.data_scope_memberships m
    where m.user_id = new.id;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_user_data_scope_membership() from public, anon, authenticated;

drop trigger if exists users_sync_data_scope_membership on public.users;
create trigger users_sync_data_scope_membership
after insert or update of data_class, institution_id on public.users
for each row
execute function public.sync_user_data_scope_membership();
