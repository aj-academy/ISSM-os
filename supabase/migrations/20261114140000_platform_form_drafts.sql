-- Platform form-draft recovery store (session resilience).
-- APPROVAL REQUIRED before applying to shared QA or Production.
-- Enable app usage only with ISSM_FORM_DRAFTS_ENABLED=true after apply.
-- Backward compatible: additive table + RLS; no existing object changes.

create table if not exists public.platform_form_drafts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  domain text not null,
  record_key text not null,
  version integer not null default 1 check (version > 0),
  payload jsonb not null default '{}'::jsonb,
  idempotency_key text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_form_drafts_domain_len check (char_length(domain) between 3 and 120),
  constraint platform_form_drafts_record_key_len check (char_length(record_key) between 1 and 200),
  constraint platform_form_drafts_unique_owner unique (institution_id, user_id, domain, record_key)
);

create index if not exists platform_form_drafts_user_updated_idx
  on public.platform_form_drafts (user_id, updated_at desc);

create index if not exists platform_form_drafts_institution_domain_idx
  on public.platform_form_drafts (institution_id, domain);

alter table public.platform_form_drafts enable row level security;

-- Owner-only access within the same institution. GSA may read for support.
drop policy if exists platform_form_drafts_select_own on public.platform_form_drafts;
create policy platform_form_drafts_select_own
  on public.platform_form_drafts
  for select
  to authenticated
  using (
    user_id = public.current_app_user_id()
    and institution_id = public.current_app_user_institution_id()
  );

drop policy if exists platform_form_drafts_insert_own on public.platform_form_drafts;
create policy platform_form_drafts_insert_own
  on public.platform_form_drafts
  for insert
  to authenticated
  with check (
    user_id = public.current_app_user_id()
    and institution_id = public.current_app_user_institution_id()
  );

drop policy if exists platform_form_drafts_update_own on public.platform_form_drafts;
create policy platform_form_drafts_update_own
  on public.platform_form_drafts
  for update
  to authenticated
  using (
    user_id = public.current_app_user_id()
    and institution_id = public.current_app_user_institution_id()
  )
  with check (
    user_id = public.current_app_user_id()
    and institution_id = public.current_app_user_institution_id()
  );

drop policy if exists platform_form_drafts_delete_own on public.platform_form_drafts;
create policy platform_form_drafts_delete_own
  on public.platform_form_drafts
  for delete
  to authenticated
  using (
    user_id = public.current_app_user_id()
    and institution_id = public.current_app_user_institution_id()
  );

comment on table public.platform_form_drafts is
  'Server-side recoverable form drafts. Not a substitute for business DRAFT entity status. Feature-flagged in app.';
