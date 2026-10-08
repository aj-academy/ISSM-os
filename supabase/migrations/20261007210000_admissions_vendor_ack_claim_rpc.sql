-- Atomic claim for vendor acknowledgement worker (FOR UPDATE SKIP LOCKED).
-- Additive. Depends on admission_vendor_acknowledgements from prior hub migrations.

create or replace function public.admissions_claim_vendor_acknowledgements(
  p_limit integer default 25,
  p_stale_seconds integer default 600
)
returns setof public.admission_vendor_acknowledgements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
  v_stale integer := greatest(60, coalesce(p_stale_seconds, 600));
begin
  return query
  with candidates as (
    select a.id
    from public.admission_vendor_acknowledgements a
    where (
      a.status = 'QUEUED'
      and (a.next_attempt_at is null or a.next_attempt_at <= now())
    )
    or (
      a.status = 'PROCESSING'
      and a.last_attempt_at is not null
      and a.last_attempt_at < now() - make_interval(secs => v_stale)
    )
    order by a.created_at asc
    for update skip locked
    limit v_limit
  )
  update public.admission_vendor_acknowledgements a
  set status = 'PROCESSING',
      last_attempt_at = now(),
      attempt_count = a.attempt_count + 1,
      updated_at = now()
  from candidates c
  where a.id = c.id
  returning a.*;
end;
$$;

revoke all on function public.admissions_claim_vendor_acknowledgements(integer, integer)
  from public, anon, authenticated;

comment on function public.admissions_claim_vendor_acknowledgements(integer, integer) is
  'SECURITY DEFINER. Claims due vendor acknowledgement rows with SKIP LOCKED. Service role / cron worker only.';
