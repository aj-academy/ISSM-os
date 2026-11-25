-- ISSM College OS
-- Notifications V1 (Admissions + Operations + Realtime Private Broadcast + Web Push)
-- Additive and backwards-compatible with existing Academics notifications (20260912240000).
-- Does not modify Production. Does not grant client inserts on notifications or push_deliveries.

-- ---------------------------------------------------------------------------
-- 1. Extend notification_events for Admissions & Operations event types
-- ---------------------------------------------------------------------------
alter table public.notification_events
  add column if not exists dedupe_key text;

alter table public.notification_events
  drop constraint if exists notification_events_key_check;

alter table public.notification_events
  add constraint notification_events_key_check check (event_key in (
    -- Existing Academics keys
    'TIMETABLE_CREATED',
    'TIMETABLE_UPDATED',
    'TIMETABLE_CANCELLED',
    'TIMETABLE_RESCHEDULED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_UPDATED',
    'MARKS_PUBLISHED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    -- Admissions & Operations V1 keys
    'NEW_LEAD_RECEIVED',
    'LEAD_ASSIGNED',
    'LEAD_REASSIGNED',
    'FOLLOWUP_DUE',
    'FOLLOWUP_OVERDUE',
    'APPLICATION_SUBMITTED',
    'APPLICATION_STATUS_CHANGED',
    'INTERVIEW_SCHEDULED',
    'INTERVIEW_RESCHEDULED',
    'ASSESSMENT_PENDING',
    'ADMISSION_STATUS_CHANGED',
    'EMAIL_DELIVERY_FAILURE',
    'WHATSAPP_DELIVERY_FAILURE',
    'WEBSITE_INTEGRATION_FAILURE',
    'SYSTEM_WORKFLOW_FAILURE'
  ));

create unique index if not exists notification_events_inst_dedupe_uidx
  on public.notification_events (institution_id, dedupe_key)
  where dedupe_key is not null;

-- ---------------------------------------------------------------------------
-- 2. Extend public.notifications safely (preserve Academics columns & data)
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column if not exists event_type text,
  add column if not exists category text not null default 'GENERAL',
  add column if not exists priority text not null default 'NORMAL',
  add column if not exists target_type text,
  add column if not exists target_id uuid,
  add column if not exists dedupe_key text,
  add column if not exists expires_at timestamptz;

alter table public.notifications
  drop constraint if exists notifications_category_check;
alter table public.notifications
  add constraint notifications_category_check check (
    category in (
      'GENERAL',
      'ACADEMICS',
      'ADMISSIONS_LEADS',
      'ADMISSIONS_FOLLOWUPS',
      'ADMISSIONS_APPLICATIONS',
      'ADMISSIONS_INTERVIEWS',
      'ADMISSIONS_ASSESSMENTS',
      'ADMISSIONS_STATUS',
      'OPERATIONS_ALERTS'
    )
  );

alter table public.notifications
  drop constraint if exists notifications_priority_check;
alter table public.notifications
  add constraint notifications_priority_check check (
    priority in ('LOW', 'NORMAL', 'HIGH', 'URGENT')
  );

create unique index if not exists notifications_inst_user_dedupe_uidx
  on public.notifications (institution_id, user_id, dedupe_key)
  where dedupe_key is not null;

create index if not exists notifications_user_inst_unread_idx
  on public.notifications (user_id, institution_id, created_at desc)
  where read_at is null;

create index if not exists notifications_user_inst_created_idx
  on public.notifications (user_id, institution_id, created_at desc, id desc);

create index if not exists notifications_expires_idx
  on public.notifications (expires_at)
  where expires_at is not null;

-- Protect all non-read_at columns on update so authenticated users cannot
-- reassign recipients, alter metadata, or rewrite notification payloads.
create or replace function public.notifications_protect_immutable_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.event_id is distinct from old.event_id
     or new.user_id is distinct from old.user_id
     or new.institution_id is distinct from old.institution_id
     or new.title is distinct from old.title
     or new.body_text is distinct from old.body_text
     or new.cta_path is distinct from old.cta_path
     or new.importance is distinct from old.importance
     or new.event_type is distinct from old.event_type
     or new.category is distinct from old.category
     or new.priority is distinct from old.priority
     or new.target_type is distinct from old.target_type
     or new.target_id is distinct from old.target_id
     or new.dedupe_key is distinct from old.dedupe_key
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Notification content cannot be changed.';
  end if;
  return new;
end;
$$;

-- Tighten RLS to enforce explicit institution isolation in addition to user_id = auth.uid().
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own
on public.notifications
for select
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

drop policy if exists notifications_update_own_read on public.notifications;
create policy notifications_update_own_read
on public.notifications
for update
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
)
with check (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

-- ---------------------------------------------------------------------------
-- 3. push_subscriptions (per-user, per-device, ownership-protected)
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  device_id text not null,
  device_label text not null default 'Browser',
  platform text not null default 'WEB',
  user_agent_summary text,
  endpoint text not null,
  endpoint_hash text not null,
  p256dh text not null,
  auth_secret text not null,
  enabled boolean not null default true,
  failure_count integer not null default 0,
  last_error_code text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  disabled_at timestamptz,
  disabled_reason text,
  constraint push_subscriptions_device_id_not_blank check (length(btrim(device_id)) >= 8 and length(btrim(device_id)) <= 128),
  constraint push_subscriptions_device_label_len check (length(btrim(device_label)) between 1 and 80),
  constraint push_subscriptions_platform_check check (platform in ('DESKTOP_WEB', 'ANDROID_WEB', 'IOS_PWA', 'WEB', 'OTHER')),
  constraint push_subscriptions_endpoint_https check (endpoint ~ '^https://'),
  constraint push_subscriptions_failure_count_check check (failure_count >= 0),
  constraint push_subscriptions_user_device_uidx unique (user_id, device_id),
  constraint push_subscriptions_endpoint_hash_uidx unique (endpoint_hash)
);

create index if not exists push_subscriptions_user_active_idx
  on public.push_subscriptions (institution_id, user_id, last_seen_at desc)
  where enabled = true and disabled_at is null;

create index if not exists push_subscriptions_disabled_cleanup_idx
  on public.push_subscriptions (disabled_at)
  where disabled_at is not null;

alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;

revoke all on table public.push_subscriptions from public, anon, authenticated;
-- Sensitive cryptographic keys (endpoint, p256dh, auth_secret) are NEVER selectable by browser clients.
grant select (
  id,
  institution_id,
  user_id,
  device_id,
  device_label,
  platform,
  user_agent_summary,
  enabled,
  failure_count,
  last_error_code,
  created_at,
  last_seen_at,
  disabled_at,
  disabled_reason
) on table public.push_subscriptions to authenticated;
grant delete on table public.push_subscriptions to authenticated;

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own
on public.push_subscriptions
for select
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own
on public.push_subscriptions
for delete
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

-- ---------------------------------------------------------------------------
-- 4. notification_preferences (per-user, per-category)
-- ---------------------------------------------------------------------------
create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  category text not null,
  in_app_enabled boolean not null default true,
  push_enabled boolean not null default true,
  non_critical_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_preferences_category_check check (
    category in (
      'ADMISSIONS_LEADS',
      'ADMISSIONS_FOLLOWUPS',
      'ADMISSIONS_APPLICATIONS',
      'ADMISSIONS_INTERVIEWS',
      'ADMISSIONS_ASSESSMENTS',
      'ADMISSIONS_STATUS',
      'OPERATIONS_ALERTS'
    )
  ),
  constraint notification_preferences_inst_user_cat_uidx unique (institution_id, user_id, category)
);

drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at
before update on public.notification_preferences
for each row execute function public.set_updated_at();

alter table public.notification_preferences enable row level security;
alter table public.notification_preferences force row level security;
revoke all on table public.notification_preferences from public, anon, authenticated;
grant select, insert, update on table public.notification_preferences to authenticated;

drop policy if exists notification_preferences_select_own on public.notification_preferences;
create policy notification_preferences_select_own
on public.notification_preferences
for select
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

drop policy if exists notification_preferences_insert_own on public.notification_preferences;
create policy notification_preferences_insert_own
on public.notification_preferences
for insert
to authenticated
with check (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own
on public.notification_preferences
for update
to authenticated
using (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
)
with check (
  user_id = auth.uid()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
);

-- ---------------------------------------------------------------------------
-- 5. push_deliveries (server-only queue with bounded retries)
-- ---------------------------------------------------------------------------
create table if not exists public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  notification_id uuid not null references public.notifications (id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete restrict,
  status text not null default 'QUEUED',
  dedupe_key text not null,
  attempt_count integer not null default 0,
  max_attempts integer not null default 3,
  next_attempt_at timestamptz not null default now(),
  last_status_code integer,
  last_error_code text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_deliveries_status_check check (
    status in ('QUEUED', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED', 'EXPIRED')
  ),
  constraint push_deliveries_attempts_check check (attempt_count >= 0 and max_attempts >= 1),
  constraint push_deliveries_notif_sub_uidx unique (notification_id, subscription_id),
  constraint push_deliveries_dedupe_uidx unique (dedupe_key)
);

create index if not exists push_deliveries_queue_idx
  on public.push_deliveries (status, next_attempt_at, created_at)
  where status in ('QUEUED', 'FAILED');

create index if not exists push_deliveries_user_recent_idx
  on public.push_deliveries (user_id, created_at desc);

drop trigger if exists push_deliveries_set_updated_at on public.push_deliveries;
create trigger push_deliveries_set_updated_at
before update on public.push_deliveries
for each row execute function public.set_updated_at();

alter table public.push_deliveries enable row level security;
alter table public.push_deliveries force row level security;
revoke all on table public.push_deliveries from public, anon, authenticated;

-- Atomic worker claim (service_role only).
create or replace function public.claim_push_deliveries(p_limit integer default 25)
returns setof public.push_deliveries
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    p_limit := 25;
  end if;
  return query
  with due as (
    select d.id
    from public.push_deliveries d
    where d.status in ('QUEUED', 'FAILED')
      and d.attempt_count < d.max_attempts
      and d.next_attempt_at <= now()
    order by d.created_at asc
    limit p_limit
    for update skip locked
  )
  update public.push_deliveries p
     set status = 'PROCESSING',
         attempt_count = p.attempt_count + 1,
         updated_at = now()
    from due
   where p.id = due.id
  returning p.*;
end;
$$;

revoke all on function public.claim_push_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_push_deliveries(integer) to service_role;

-- Retention cleanup helper (service_role only).
create or replace function public.purge_expired_notifications(p_batch_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_batch_limit, 500), 2000));
  v_deleted_notifications integer := 0;
  v_deleted_subscriptions integer := 0;
begin
  with target_notifs as (
    select id
    from public.notifications
    where expires_at is not null
      and expires_at <= now()
    order by expires_at asc
    limit v_limit
  )
  delete from public.notifications n
  using target_notifs t
  where n.id = t.id;
  get diagnostics v_deleted_notifications = row_count;

  with target_subs as (
    select id
    from public.push_subscriptions
    where disabled_at is not null
      and disabled_at <= now() - interval '90 days'
    order by disabled_at asc
    limit v_limit
  )
  delete from public.push_subscriptions s
  using target_subs t
  where s.id = t.id;
  get diagnostics v_deleted_subscriptions = row_count;

  return jsonb_build_object(
    'deletedNotifications', v_deleted_notifications,
    'deletedSubscriptions', v_deleted_subscriptions
  );
end;
$$;

revoke all on function public.purge_expired_notifications(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_notifications(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Supabase Realtime private broadcast RLS (user + institution scoped)
-- ---------------------------------------------------------------------------
do $$
declare
  v_rls_enabled boolean := false;
begin
  if to_regclass('realtime.messages') is not null then
    -- realtime.messages is owned by supabase_realtime_admin with RLS enabled by default;
    -- postgres manages policies via supautils but cannot execute ALTER TABLE on it.
    select c.relrowsecurity
      into v_rls_enabled
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'realtime'
       and c.relname = 'messages';

    if not coalesce(v_rls_enabled, false) then
      raise exception 'realtime.messages must already have RLS enabled before creating private broadcast policy';
    end if;

    drop policy if exists issm_notifications_private_broadcast_select on realtime.messages;
    create policy issm_notifications_private_broadcast_select
      on realtime.messages
      for select
      to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and realtime.topic() = (
          'notifications:' || public.current_app_user_institution_id()::text || ':' || auth.uid()::text
        )
        and public.current_app_user_is_active()
      );
  end if;
end;
$$;
