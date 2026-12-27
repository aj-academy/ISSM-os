-- ISSM OS — one-round-trip exact unread notification count.
-- Splits expires_at IS NULL and expires_at > now() so the count stays index-friendly.
-- SECURITY INVOKER: notification RLS, institution scope, and REAL/TEST isolation stay on.
-- Production apply requires explicit approval.

begin;

create or replace function public.notifications_count_own_unread(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_now timestamptz default now()
)
returns integer
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_institution_id uuid;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'NOTIFICATION_FORBIDDEN: You do not have access.' using errcode = '42501';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    raise exception 'NOTIFICATION_FORBIDDEN: No active institution.' using errcode = '42501';
  end if;

  select (
    (
      select count(*)
      from public.notifications notification_row
      where notification_row.user_id = v_uid
        and notification_row.institution_id = v_institution_id
        and notification_row.read_at is null
        and notification_row.expires_at is null
        and (p_from is null or notification_row.created_at >= p_from)
        and (p_to is null or notification_row.created_at <= p_to)
    )
    +
    (
      select count(*)
      from public.notifications notification_row
      where notification_row.user_id = v_uid
        and notification_row.institution_id = v_institution_id
        and notification_row.read_at is null
        and notification_row.expires_at > coalesce(p_now, now())
        and (p_from is null or notification_row.created_at >= p_from)
        and (p_to is null or notification_row.created_at <= p_to)
    )
  )::int
  into v_count;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.notifications_count_own_unread(timestamptz, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.notifications_count_own_unread(timestamptz, timestamptz, timestamptz)
  to authenticated;

comment on function public.notifications_count_own_unread(timestamptz, timestamptz, timestamptz) is
  'SECURITY INVOKER exact unread badge count for the current user. Expiration uses split predicates. RLS and REAL/TEST isolation stay on.';

commit;
