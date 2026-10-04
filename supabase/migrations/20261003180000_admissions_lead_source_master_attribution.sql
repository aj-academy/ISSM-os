-- Lead Source master catalogue + multi-touch source attributions.
-- Additive / non-destructive. Preserves admission_leads.source text for reporting.
-- Business: Super Admin + Admissions Admin manage catalogue; first acquisition stays primary.

-- ---------------------------------------------------------------------------
-- Permission helper: source master managers (NOT counsellors / managers)
-- Maps business "Admissions Head" → ADMISSIONS_ADMIN + module/global admin.
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_lead_source_manager()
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
          and m.role_code = 'ADMISSIONS_ADMIN'
      )
    );
$$;

comment on function public.is_admissions_lead_source_manager() is
  'True for Global Super Admin / ADMISSIONS MODULE_ADMIN / ADMISSIONS_ADMIN (Admissions Head). Used for lead source catalogue management.';

revoke all on function public.is_admissions_lead_source_manager() from public, anon;
grant execute on function public.is_admissions_lead_source_manager() to authenticated;

-- ---------------------------------------------------------------------------
-- Source master
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_sources (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  category text not null default 'OTHER',
  is_active boolean not null default true,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  constraint admission_lead_sources_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_lead_sources_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_lead_sources_category_check check (
    category in (
      'DIGITAL',
      'WEBSITE',
      'WHATSAPP',
      'WALK_IN',
      'REFERRAL',
      'COLLEGE',
      'EVENT',
      'PARTNER',
      'VENDOR',
      'PHONE',
      'EMAIL',
      'IMPORT',
      'OTHER'
    )
  )
);

comment on table public.admission_lead_sources is
  'Institution-scoped authorised lead acquisition source catalogue. Soft-deactivate only; never hard-delete referenced rows.';

create unique index if not exists admission_lead_sources_inst_code_uidx
  on public.admission_lead_sources (institution_id, lower(btrim(code)));

create unique index if not exists admission_lead_sources_inst_name_uidx
  on public.admission_lead_sources (institution_id, lower(btrim(name)));

create unique index if not exists admission_lead_sources_id_inst_uidx
  on public.admission_lead_sources (id, institution_id);

create index if not exists admission_lead_sources_inst_active_idx
  on public.admission_lead_sources (institution_id, is_active, name);

create trigger admission_lead_sources_set_updated_at
before update on public.admission_lead_sources
for each row execute function public.set_updated_at();

alter table public.admission_lead_sources enable row level security;
alter table public.admission_lead_sources force row level security;
revoke all on table public.admission_lead_sources from public, anon;

create policy admission_lead_sources_select on public.admission_lead_sources
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_leads_reader()
      or public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );

create policy admission_lead_sources_insert on public.admission_lead_sources
  for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_source_manager()
  );

create policy admission_lead_sources_update on public.admission_lead_sources
  for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_source_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_source_manager()
  );

-- No delete policy — deactivate only.
grant select, insert, update on table public.admission_lead_sources to authenticated;

-- ---------------------------------------------------------------------------
-- Attributions (multi-vendor / multi-touch history)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_source_attributions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  source_id uuid not null,
  origin text not null default 'OTHER',
  is_primary boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  captured_by_user_id uuid references public.users (id) on delete set null,
  import_batch_id uuid,
  intake_event_id uuid,
  external_reference text,
  form_or_campaign text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_lead_source_attributions_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_source_attributions_source_fkey
    foreign key (source_id, institution_id)
    references public.admission_lead_sources (id, institution_id)
    on delete restrict,
  constraint admission_lead_source_attributions_origin_check check (
    origin in (
      'MANUAL',
      'IMPORT',
      'WEBSITE',
      'INTEGRATION',
      'APPLICATION',
      'OTHER'
    )
  )
);

comment on table public.admission_lead_source_attributions is
  'Every acquisition encounter for a lead. Primary acquisition is first-valid; later vendors append history without overwriting primary.';

create unique index if not exists admission_lead_source_attributions_lead_source_uidx
  on public.admission_lead_source_attributions (lead_id, source_id);

create unique index if not exists admission_lead_source_attributions_one_primary_uidx
  on public.admission_lead_source_attributions (lead_id)
  where is_primary;

create index if not exists admission_lead_source_attributions_inst_source_idx
  on public.admission_lead_source_attributions (institution_id, source_id, first_seen_at desc);

create index if not exists admission_lead_source_attributions_lead_seen_idx
  on public.admission_lead_source_attributions (lead_id, last_seen_at desc);

create trigger admission_lead_source_attributions_set_updated_at
before update on public.admission_lead_source_attributions
for each row execute function public.set_updated_at();

alter table public.admission_lead_source_attributions enable row level security;
alter table public.admission_lead_source_attributions force row level security;
revoke all on table public.admission_lead_source_attributions from public, anon;

create policy admission_lead_source_attributions_select
  on public.admission_lead_source_attributions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_source_attributions_insert
  on public.admission_lead_source_attributions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  );

create policy admission_lead_source_attributions_update
  on public.admission_lead_source_attributions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );

grant select, insert, update on table public.admission_lead_source_attributions to authenticated;

-- ---------------------------------------------------------------------------
-- Lead primary source FK (keep legacy text source in sync via app/trigger)
-- ---------------------------------------------------------------------------
alter table public.admission_leads
  add column if not exists primary_source_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_leads_primary_source_fkey'
  ) then
    alter table public.admission_leads
      add constraint admission_leads_primary_source_fkey
      foreign key (primary_source_id, institution_id)
      references public.admission_lead_sources (id, institution_id)
      on delete restrict;
  end if;
end $$;

create index if not exists admission_leads_inst_primary_source_idx
  on public.admission_leads (institution_id, primary_source_id);

-- Drop rigid enum check so institution catalogue can add vendor sources.
-- Application + seed still keep legacy codes; new codes come from the master.
alter table public.admission_leads
  drop constraint if exists admission_leads_source_check;

alter table public.admission_lead_import_batches
  drop constraint if exists admission_lead_import_batches_source_check;

-- ---------------------------------------------------------------------------
-- Seed system sources for every institution that already uses Admissions
-- ---------------------------------------------------------------------------
insert into public.admission_lead_sources (
  institution_id, code, name, category, is_active, is_system
)
select
  i.id,
  s.code,
  s.name,
  s.category,
  true,
  true
from public.institutions i
cross join (
  values
    ('WEBSITE', 'Website', 'WEBSITE'),
    ('WALK_IN', 'Walk-in', 'WALK_IN'),
    ('PHONE', 'Phone', 'PHONE'),
    ('WHATSAPP', 'WhatsApp', 'WHATSAPP'),
    ('EMAIL', 'Email', 'EMAIL'),
    ('COLLEGE_EVENT', 'College event', 'EVENT'),
    ('REFERRAL', 'Referral', 'REFERRAL'),
    ('SOCIAL_MEDIA', 'Social media', 'DIGITAL'),
    ('CAMPAIGN', 'Campaign', 'COLLEGE'),
    ('META_LEAD_ADS', 'Meta Lead Ads', 'DIGITAL'),
    ('GOOGLE_ADS', 'Google Ads', 'DIGITAL'),
    ('GOOGLE_SHEETS', 'Google Sheets', 'IMPORT'),
    ('MANUAL_IMPORT', 'Manual Import', 'IMPORT'),
    ('OTHER', 'Other', 'OTHER')
) as s(code, name, category)
where (
  exists (
    select 1 from public.user_module_access uma
    where uma.institution_id = i.id
      and uma.module = 'ADMISSIONS'
      and uma.status = 'ACTIVE'
  )
  or exists (
    select 1 from public.admission_leads l
    where l.institution_id = i.id
  )
)
  and not exists (
    select 1 from public.admission_lead_sources existing
    where existing.institution_id = i.id
      and lower(btrim(existing.code)) = lower(btrim(s.code))
  );

-- Capture any legacy source codes already on leads that are not in the system seed.
insert into public.admission_lead_sources (
  institution_id, code, name, category, is_active, is_system
)
select distinct
  l.institution_id,
  upper(btrim(l.source)),
  initcap(replace(lower(btrim(l.source)), '_', ' ')),
  'OTHER',
  true,
  false
from public.admission_leads l
where l.source is not null
  and length(btrim(l.source)) > 0
  and not exists (
    select 1 from public.admission_lead_sources s
    where s.institution_id = l.institution_id
      and lower(btrim(s.code)) = lower(btrim(l.source))
  );

-- Backfill primary_source_id + primary attribution
update public.admission_leads l
set primary_source_id = s.id
from public.admission_lead_sources s
where s.institution_id = l.institution_id
  and lower(btrim(s.code)) = lower(btrim(l.source))
  and l.primary_source_id is null;

insert into public.admission_lead_source_attributions (
  institution_id,
  lead_id,
  source_id,
  origin,
  is_primary,
  first_seen_at,
  last_seen_at,
  form_or_campaign
)
select
  l.institution_id,
  l.id,
  l.primary_source_id,
  case
    when l.external_provider is not null then 'INTEGRATION'
    else 'OTHER'
  end,
  true,
  coalesce(l.intake_received_at, l.created_at, now()),
  coalesce(l.intake_received_at, l.created_at, now()),
  l.external_form_or_campaign
from public.admission_leads l
where l.primary_source_id is not null
  and not exists (
    select 1 from public.admission_lead_source_attributions a
    where a.lead_id = l.id
      and a.source_id = l.primary_source_id
  );

-- Primary source change audit (append-only)
create table if not exists public.admission_lead_primary_source_changes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  old_source_id uuid,
  new_source_id uuid not null,
  reason text not null,
  changed_by uuid references public.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  constraint admission_lead_primary_source_changes_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_primary_source_changes_reason_not_blank
    check (length(btrim(reason)) > 0)
);

create index if not exists admission_lead_primary_source_changes_lead_idx
  on public.admission_lead_primary_source_changes (lead_id, changed_at desc);

alter table public.admission_lead_primary_source_changes enable row level security;
alter table public.admission_lead_primary_source_changes force row level security;
revoke all on table public.admission_lead_primary_source_changes from public, anon;

create policy admission_lead_primary_source_changes_select
  on public.admission_lead_primary_source_changes for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_primary_source_changes_insert
  on public.admission_lead_primary_source_changes for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_source_manager()
  );

grant select, insert on table public.admission_lead_primary_source_changes to authenticated;
