-- ISSM College OS
-- Phase 8 — Central Notification & Email Engine
-- Does not modify Phase 2–7 migrations.
-- Does not create WhatsApp, attendance, assessment, marks, or document modules.

-- ---------------------------------------------------------------------------
-- Phase 7 security hardening (new migration only)
-- timetable_recipient_user_ids was EXECUTE granted to authenticated.
-- That is a user-enumeration path if any logged-in user can call it.
-- OPTION A: revoke direct EXECUTE. Recipient resolution is internal to
-- record_notification_event_fanout (SECURITY DEFINER, manager-authorized).
-- ---------------------------------------------------------------------------
revoke all on function public.timetable_recipient_user_ids(uuid) from public, anon, authenticated;

comment on function public.timetable_recipient_user_ids(uuid) is
  'INTERNAL. EXECUTE revoked from authenticated in Phase 8. Use record_notification_event_fanout.';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.notification_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_key text not null,
  source_entity_type text not null,
  source_entity_id uuid not null,
  actor_user_id uuid references public.users (id) on delete restrict,
  title text not null,
  body_text text not null,
  cta_path text,
  importance text not null default 'NORMAL',
  email_requested boolean not null default false,
  recipient_count integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'RECORDED',
  created_at timestamptz not null default now(),
  constraint notification_events_importance_check check (importance in ('NORMAL', 'IMPORTANT')),
  constraint notification_events_status_check check (status in ('RECORDED', 'FANNED_OUT', 'PARTIAL', 'FAILED')),
  constraint notification_events_key_check check (event_key in (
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
    'ATTENDANCE_WARNING'
  )),
  constraint notification_events_recipient_count_check check (recipient_count >= 0)
);

create index notification_events_institution_created_idx
  on public.notification_events (institution_id, created_at desc);
create index notification_events_source_idx
  on public.notification_events (source_entity_type, source_entity_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_id uuid not null references public.notification_events (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  title text not null,
  body_text text not null,
  cta_path text,
  importance text not null default 'NORMAL',
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_importance_check check (importance in ('NORMAL', 'IMPORTANT')),
  constraint notifications_event_user_uidx unique (event_id, user_id)
);

create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;
create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create table public.email_deliveries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_id uuid not null references public.notification_events (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  to_email text not null,
  template_key text not null,
  status text not null default 'QUEUED',
  idempotency_key text not null,
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz,
  provider_message_id text,
  provider_event_id text,
  last_error_code text,
  last_error_message text,
  sent_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_deliveries_status_check check (status in (
    'QUEUED',
    'PROCESSING',
    'PROVIDER_ACCEPTED',
    'DELIVERED',
    'FAILED',
    'BOUNCED',
    'SKIPPED'
  )),
  constraint email_deliveries_idempotency_uidx unique (idempotency_key),
  constraint email_deliveries_event_user_template_uidx unique (event_id, user_id, template_key),
  constraint email_deliveries_attempts_check check (attempt_count >= 0 and max_attempts >= 1)
);

create index email_deliveries_queue_idx
  on public.email_deliveries (status, next_attempt_at, created_at);
create index email_deliveries_institution_idx
  on public.email_deliveries (institution_id, created_at desc);
create index email_deliveries_provider_message_idx
  on public.email_deliveries (provider_message_id);

create trigger email_deliveries_set_updated_at
before update on public.email_deliveries
for each row execute function public.set_updated_at();

-- Users may only change read_at on their own notification rows.
create or replace function public.notifications_protect_immutable_columns()
returns trigger
language plpgsql
as $$
begin
  if new.event_id is distinct from old.event_id
     or new.user_id is distinct from old.user_id
     or new.institution_id is distinct from old.institution_id
     or new.title is distinct from old.title
     or new.body_text is distinct from old.body_text
     or new.cta_path is distinct from old.cta_path
     or new.importance is distinct from old.importance then
    raise exception 'Notification content cannot be changed.';
  end if;
  return new;
end;
$$;

create trigger notifications_protect_immutable_columns
before update on public.notifications
for each row execute function public.notifications_protect_immutable_columns();

-- Default email policy: DISABLED until DEC-08 is decided.
insert into public.app_settings (institution_id, key, value)
select i.id, 'email.events', '{
  "TIMETABLE_CREATED": false,
  "TIMETABLE_UPDATED": false,
  "TIMETABLE_CANCELLED": false,
  "TIMETABLE_RESCHEDULED": false
}'::jsonb
from public.institutions i
on conflict (institution_id, key) do nothing;

-- ---------------------------------------------------------------------------
-- Recipient helper used only by DEFINER fan-out (not granted to authenticated)
-- ---------------------------------------------------------------------------
create or replace function public.notification_assignment_recipients(p_faculty_assignment_id uuid)
returns table (
  user_id uuid,
  to_email text,
  kind text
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
  )
  select u.id, u.email, 'FACULTY'::text
  from assignment a
  join public.faculty_profiles fp on fp.id = a.faculty_profile_id
  join public.users u on u.id = fp.user_id
  where u.status = 'ACTIVE'
    and fp.status = 'ACTIVE'
  union
  select distinct u.id, u.email, 'STUDENT'::text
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

revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated;

comment on function public.notification_assignment_recipients(uuid) is
  'SECURITY DEFINER. Internal recipient snapshot. EXECUTE revoked from authenticated. No phone. Email only for queued delivery.';

-- Manager authorization for one or more assignments.
create or replace function public.notification_caller_can_manage_assignments(p_assignment_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and p_assignment_ids is not null
    and cardinality(p_assignment_ids) > 0
    and (
      public.is_super_admin()
      or public.is_faculty_coordinator()
    )
    and not exists (
      select 1
      from unnest(p_assignment_ids) as aid(id)
      left join public.faculty_assignments a on a.id = aid.id
      where a.id is null
         or a.institution_id is distinct from public.current_app_user_institution_id()
         or (
           not public.is_super_admin()
           and not public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
         )
    )
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

comment on function public.notification_caller_can_manage_assignments(uuid[]) is
  'SECURITY DEFINER. Boolean only. Super Admin or in-scope Coordinator. No recipient dump.';

-- Count-only preview (no user IDs).
create or replace function public.count_timetable_notification_recipients(p_faculty_assignment_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.notification_caller_can_manage_assignments(array[p_faculty_assignment_id])
    then (select count(*)::integer from public.notification_assignment_recipients(p_faculty_assignment_id))
    else 0
  end
$$;

revoke all on function public.count_timetable_notification_recipients(uuid) from public, anon;
grant execute on function public.count_timetable_notification_recipients(uuid) to authenticated;

comment on function public.count_timetable_notification_recipients(uuid) is
  'SECURITY DEFINER. Returns a count only. Unauthorized callers receive 0. No user IDs.';

-- Atomic event + inbox + email queue. Recipients resolved server-side.
create or replace function public.record_notification_event_fanout(
  p_event_key text,
  p_source_entity_type text,
  p_source_entity_id uuid,
  p_assignment_ids uuid[],
  p_title text,
  p_body_text text,
  p_cta_student text,
  p_cta_faculty text,
  p_importance text,
  p_template_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_institution uuid;
  v_event_id uuid;
  v_email_requested boolean := false;
  v_policy jsonb;
  v_count integer := 0;
begin
  if p_assignment_ids is null or array_length(p_assignment_ids, 1) is null then
    raise exception 'NOTIFICATION_NO_ASSIGNMENTS';
  end if;
  if not public.notification_caller_can_manage_assignments(p_assignment_ids) then
    raise exception 'NOTIFICATION_FORBIDDEN';
  end if;

  v_institution := public.current_app_user_institution_id();

  select s.value
    into v_policy
  from public.app_settings s
  where s.institution_id = v_institution
    and s.key = 'email.events';
  v_email_requested := coalesce((v_policy ->> p_event_key)::boolean, false);

  insert into public.notification_events (
    institution_id, event_key, source_entity_type, source_entity_id,
    actor_user_id, title, body_text, cta_path, importance,
    email_requested, metadata, status
  ) values (
    v_institution, p_event_key, p_source_entity_type, p_source_entity_id,
    auth.uid(), p_title, p_body_text, p_cta_student, p_importance,
    v_email_requested, coalesce(p_metadata, '{}'::jsonb), 'RECORDED'
  )
  returning id into v_event_id;

  insert into public.notifications (
    institution_id, event_id, user_id, title, body_text, cta_path, importance
  )
  select
    v_institution,
    v_event_id,
    r.user_id,
    p_title,
    p_body_text,
    case when r.kind = 'FACULTY' then p_cta_faculty else p_cta_student end,
    p_importance
  from (
    select distinct on (user_id) user_id, to_email, kind
    from (
      select rec.user_id, rec.to_email, rec.kind
      from unnest(p_assignment_ids) as aid(id)
      join lateral public.notification_assignment_recipients(aid.id) rec on true
    ) raw
    order by user_id, kind
  ) r
  on conflict (event_id, user_id) do nothing;

  get diagnostics v_count = row_count;

  if v_email_requested then
    insert into public.email_deliveries (
      institution_id, event_id, user_id, to_email, template_key, status,
      idempotency_key, next_attempt_at
    )
    select
      v_institution,
      v_event_id,
      r.user_id,
      r.to_email,
      p_template_key,
      'QUEUED',
      v_event_id::text || ':' || r.user_id::text || ':email:' || p_template_key,
      now()
    from (
      select distinct on (user_id) user_id, to_email
      from (
        select rec.user_id, rec.to_email
        from unnest(p_assignment_ids) as aid(id)
        join lateral public.notification_assignment_recipients(aid.id) rec on true
      ) raw
      order by user_id
    ) r
    on conflict (idempotency_key) do nothing;
  end if;

  update public.notification_events
     set recipient_count = v_count,
         status = 'FANNED_OUT'
   where id = v_event_id;

  return v_event_id;
end;
$$;

revoke all on function public.record_notification_event_fanout(text, text, uuid, uuid[], text, text, text, text, text, text, jsonb)
  from public, anon;
grant execute on function public.record_notification_event_fanout(text, text, uuid, uuid[], text, text, text, text, text, text, jsonb)
  to authenticated;

comment on function public.record_notification_event_fanout(text, text, uuid, uuid[], text, text, text, text, text, text, jsonb) is
  'SECURITY DEFINER. Manager-only fan-out. Recipients resolved internally. Browser cannot supply user IDs. Email send is not performed here.';

-- Worker claim: service_role only. Atomic SKIP LOCKED.
create or replace function public.claim_email_deliveries(p_limit integer)
returns setof public.email_deliveries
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
    from public.email_deliveries d
    where d.status in ('QUEUED', 'FAILED')
      and d.attempt_count < d.max_attempts
      and (d.next_attempt_at is null or d.next_attempt_at <= now())
    order by d.created_at
    limit p_limit
    for update skip locked
  )
  update public.email_deliveries e
     set status = 'PROCESSING',
         attempt_count = e.attempt_count + 1,
         updated_at = now()
    from due
   where e.id = due.id
  returning e.*;
end;
$$;

revoke all on function public.claim_email_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_email_deliveries(integer) to service_role;

comment on function public.claim_email_deliveries(integer) is
  'SECURITY DEFINER. Worker claim with FOR UPDATE SKIP LOCKED. EXECUTE not granted to authenticated. Call via service-role worker only.';

-- ---------------------------------------------------------------------------
-- Grants and RLS
-- ---------------------------------------------------------------------------
revoke all on table public.notification_events from public, anon, authenticated;
revoke all on table public.notifications from public, anon, authenticated;
revoke all on table public.email_deliveries from public, anon, authenticated;

grant select on table public.notification_events to authenticated;
grant select, update on table public.notifications to authenticated;
grant select on table public.email_deliveries to authenticated;

alter table public.notification_events enable row level security;
alter table public.notifications enable row level security;
alter table public.email_deliveries enable row level security;
alter table public.notification_events force row level security;
alter table public.notifications force row level security;
alter table public.email_deliveries force row level security;

create policy notification_events_select_super_admin
on public.notification_events
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy notifications_select_own
on public.notifications
for select
to authenticated
using (
  user_id = auth.uid()
  and public.current_app_user_is_active()
);

create policy notifications_update_own_read
on public.notifications
for update
to authenticated
using (
  user_id = auth.uid()
  and public.current_app_user_is_active()
)
with check (
  user_id = auth.uid()
  and public.current_app_user_is_active()
);

create policy email_deliveries_select_super_admin
on public.email_deliveries
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);
