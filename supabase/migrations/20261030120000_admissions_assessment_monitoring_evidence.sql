-- Assessment Center monitoring evidence: private stills, grants, and access audit.
-- Does not change official scores, attempt results, or monitoring event semantics.
-- Snapshot images expire after 10 days; event logs are retained.
-- Do not apply to production without a separate approval.

create table if not exists public.admission_assessment_monitoring_grants (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  staff_user_id uuid not null references public.users (id) on delete restrict,
  capability text not null,
  allowed boolean not null,
  updated_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_assessment_monitoring_grants_capability_check check (
    capability in ('monitoring_review', 'view_snapshots')
  ),
  constraint admission_assessment_monitoring_grants_staff_capability_uidx
    unique (institution_id, staff_user_id, capability)
);

create index if not exists admission_assessment_monitoring_grants_staff_idx
  on public.admission_assessment_monitoring_grants (institution_id, staff_user_id);

create trigger admission_assessment_monitoring_grants_set_updated_at
before update on public.admission_assessment_monitoring_grants
for each row execute function public.set_updated_at();

alter table public.admission_assessment_monitoring_grants enable row level security;
alter table public.admission_assessment_monitoring_grants force row level security;
revoke all on table public.admission_assessment_monitoring_grants from public, anon, authenticated;

create policy admission_assessment_monitoring_grants_select
  on public.admission_assessment_monitoring_grants
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      staff_user_id = public.current_app_user_id()
      or public.is_admissions_module_admin()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.admission_assessment_monitoring_grants to authenticated;
grant select, insert, update, delete on table public.admission_assessment_monitoring_grants to service_role;

comment on table public.admission_assessment_monitoring_grants is
  'Explicit monitoring-review and snapshot-image grants. Role defaults stay in application code. Authenticated clients cannot self-grant.';

create or replace function public.admissions_has_assessment_monitoring_grant(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_assessment_monitoring_grants grant_row
    where grant_row.institution_id = public.current_app_user_institution_id()
      and grant_row.staff_user_id = public.current_app_user_id()
      and grant_row.capability = p_capability
      and grant_row.allowed = true
  );
$$;

revoke all on function public.admissions_has_assessment_monitoring_grant(text) from public, anon;
grant execute on function public.admissions_has_assessment_monitoring_grant(text) to authenticated;

create or replace function public.admissions_can_review_assessment_monitoring()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admissions_module_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = public.current_app_user_id()
        and membership.institution_id = public.current_app_user_institution_id()
        and membership.status = 'ACTIVE'
        and membership.role_code = 'ADMISSIONS_ADMIN'
    )
    or (
      exists (
        select 1
        from public.admissions_staff_memberships membership
        where membership.user_id = public.current_app_user_id()
          and membership.institution_id = public.current_app_user_institution_id()
          and membership.status = 'ACTIVE'
          and membership.role_code in ('ADMISSIONS_MANAGER', 'APPLICATION_REVIEWER')
      )
      and public.admissions_has_assessment_monitoring_grant('monitoring_review')
    );
$$;

revoke all on function public.admissions_can_review_assessment_monitoring() from public, anon;
grant execute on function public.admissions_can_review_assessment_monitoring() to authenticated;

create or replace function public.admissions_can_view_assessment_monitoring_snapshots()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admissions_module_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = public.current_app_user_id()
        and membership.institution_id = public.current_app_user_institution_id()
        and membership.status = 'ACTIVE'
        and membership.role_code = 'ADMISSIONS_ADMIN'
    )
    or (
      public.admissions_can_review_assessment_monitoring()
      and public.admissions_has_assessment_monitoring_grant('view_snapshots')
    );
$$;

revoke all on function public.admissions_can_view_assessment_monitoring_snapshots() from public, anon;
grant execute on function public.admissions_can_view_assessment_monitoring_snapshots() to authenticated;

create table if not exists public.admission_met_monitoring_snapshots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attempt_id uuid not null references public.admission_met_attempts (id) on delete cascade,
  monitoring_event_id uuid references public.admission_met_monitoring_events (id) on delete set null,
  storage_bucket text not null default 'admission-met-monitoring',
  storage_object_key text not null,
  content_type text not null default 'image/jpeg',
  byte_size integer not null,
  captured_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consent_captured boolean not null default false,
  purged_at timestamptz,
  created_at timestamptz not null default now(),
  constraint admission_met_monitoring_snapshots_bucket_check check (
    storage_bucket = 'admission-met-monitoring'
  ),
  constraint admission_met_monitoring_snapshots_key_not_blank check (
    length(btrim(storage_object_key)) > 0
  ),
  constraint admission_met_monitoring_snapshots_size_check check (
    byte_size > 0 and byte_size <= 1048576
  ),
  constraint admission_met_monitoring_snapshots_content_type_check check (
    content_type in ('image/jpeg', 'image/png', 'image/webp')
  ),
  constraint admission_met_monitoring_snapshots_expiry_check check (expires_at > captured_at)
);

create unique index if not exists admission_met_monitoring_snapshots_object_uidx
  on public.admission_met_monitoring_snapshots (storage_bucket, storage_object_key);

create index if not exists admission_met_monitoring_snapshots_attempt_idx
  on public.admission_met_monitoring_snapshots (institution_id, attempt_id, captured_at desc);

create index if not exists admission_met_monitoring_snapshots_expiry_idx
  on public.admission_met_monitoring_snapshots (expires_at)
  where purged_at is null;

alter table public.admission_met_monitoring_snapshots enable row level security;
alter table public.admission_met_monitoring_snapshots force row level security;
revoke all on table public.admission_met_monitoring_snapshots from public, anon, authenticated;

-- Metadata only for authorized reviewers. Storage object keys stay server-side;
-- the application never returns them to clients without a short-lived signed URL.
create policy admission_met_monitoring_snapshots_staff_select
  on public.admission_met_monitoring_snapshots
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_met_attempt_visible_to_current_user(attempt_id)
    and public.admissions_can_view_assessment_monitoring_snapshots()
  );

grant select on table public.admission_met_monitoring_snapshots to authenticated;
grant select, insert, update, delete on table public.admission_met_monitoring_snapshots to service_role;

comment on table public.admission_met_monitoring_snapshots is
  'Private webcam still evidence for a MET attempt. Images expire after 10 days. Event logs remain after purge. Paths are never public.';

create table if not exists public.admission_met_monitoring_access_audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attempt_id uuid not null references public.admission_met_attempts (id) on delete cascade,
  snapshot_id uuid references public.admission_met_monitoring_snapshots (id) on delete set null,
  actor_user_id uuid not null references public.users (id) on delete restrict,
  action text not null,
  created_at timestamptz not null default now(),
  constraint admission_met_monitoring_access_audit_action_check check (
    action in ('VIEW_SUMMARY', 'VIEW_TIMELINE', 'VIEW_SNAPSHOT', 'DOWNLOAD_SNAPSHOT')
  )
);

create index if not exists admission_met_monitoring_access_audit_attempt_idx
  on public.admission_met_monitoring_access_audit (institution_id, attempt_id, created_at desc);

alter table public.admission_met_monitoring_access_audit enable row level security;
alter table public.admission_met_monitoring_access_audit force row level security;
revoke all on table public.admission_met_monitoring_access_audit from public, anon, authenticated;

create policy admission_met_monitoring_access_audit_select
  on public.admission_met_monitoring_access_audit
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_module_admin()
      or public.is_admissions_lead_ops_manager()
      or actor_user_id = public.current_app_user_id()
    )
  );

grant select on table public.admission_met_monitoring_access_audit to authenticated;
grant select, insert, update, delete on table public.admission_met_monitoring_access_audit to service_role;

comment on table public.admission_met_monitoring_access_audit is
  'Who opened assessment monitoring summaries or snapshot images. Inserts are service-role only.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admission-met-monitoring',
  'admission-met-monitoring',
  false,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Object names: {institution_id}/{attempt_id}/{snapshot_id}.ext
-- No public URLs. Authenticated select only for staff with the snapshot grant.
-- Inserts during an exam use the service role after a token check.
drop policy if exists admission_met_monitoring_storage_select on storage.objects;
drop policy if exists admission_met_monitoring_storage_insert on storage.objects;
drop policy if exists admission_met_monitoring_storage_update on storage.objects;
drop policy if exists admission_met_monitoring_storage_delete on storage.objects;

create policy admission_met_monitoring_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admission-met-monitoring'
    and public.admissions_storage_object_institution_id(name)
      = public.current_app_user_institution_id()
    and public.admissions_can_view_assessment_monitoring_snapshots()
  );

-- Soft-expire metadata after retention. Physical Storage cleanup stays operational.
create or replace function public.admissions_mark_expired_monitoring_snapshots(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  update public.admission_met_monitoring_snapshots snapshot_row
  set purged_at = coalesce(snapshot_row.purged_at, now())
  where snapshot_row.id in (
    select candidate.id
    from public.admission_met_monitoring_snapshots candidate
    where candidate.purged_at is null
      and candidate.expires_at <= now()
    order by candidate.expires_at
    limit least(greatest(coalesce(p_limit, 200), 1), 500)
  );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admissions_mark_expired_monitoring_snapshots(integer)
  from public, anon, authenticated;
grant execute on function public.admissions_mark_expired_monitoring_snapshots(integer)
  to service_role;
