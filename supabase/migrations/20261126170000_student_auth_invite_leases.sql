-- P0 Distributed Student Invitation & Recovery Lease Guard
-- Protects across multiple server instances / Lambdas against concurrent
-- duplicate invitation/recovery emails for the same (institution_id, normalized_email).
-- Access is restricted strictly to service_role executing SECURITY DEFINER RPCs;
-- direct table DML is revoked from public, anon, authenticated, and service_role.

create table if not exists public.student_auth_invite_leases (
  institution_id uuid not null references public.institutions(id) on delete cascade,
  normalized_email text not null,
  status text not null check (status in ('IN_FLIGHT', 'SENT', 'FAILED', 'AMBIGUOUS')),
  lease_token uuid,
  lease_expires_at timestamptz,
  sent_at timestamptz,
  cooldown_until timestamptz,
  last_outcome text,
  reclaimed_from text check (
    reclaimed_from is null or reclaimed_from in ('EXPIRED_IN_FLIGHT', 'AMBIGUOUS', 'SENT', 'FAILED')
  ),
  previous_updated_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (institution_id, normalized_email),
  constraint student_auth_invite_leases_email_nonempty
    check (char_length(btrim(normalized_email)) > 0 and normalized_email = lower(btrim(normalized_email)))
);

create index if not exists idx_student_auth_invite_leases_expires
  on public.student_auth_invite_leases (lease_expires_at)
  where status = 'IN_FLIGHT';

alter table public.student_auth_invite_leases enable row level security;
alter table public.student_auth_invite_leases force row level security;

revoke all on table public.student_auth_invite_leases from public, anon, authenticated, service_role;

create or replace function public.claim_student_auth_invite_lease(
  p_institution_id uuid,
  p_normalized_email text,
  p_lease_ttl_seconds integer default 90
)
returns table (
  outcome text,
  lease_token uuid,
  retry_until timestamptz,
  retry_after_seconds integer,
  reclaimed_from text,
  previous_updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
#variable_conflict use_column
declare
  v_email text := nullif(lower(btrim(coalesce(p_normalized_email, ''))), '');
  v_ttl integer := greatest(10, least(coalesce(p_lease_ttl_seconds, 90), 300));
  v_now timestamptz := pg_catalog.now();
  v_expires timestamptz := v_now + pg_catalog.make_interval(secs => v_ttl);
  v_token uuid := pg_catalog.gen_random_uuid();
  v_claimed_token uuid;
  v_claimed_expires timestamptz;
  v_reclaimed_from text;
  v_previous_updated_at timestamptz;
  v_existing public.student_auth_invite_leases%rowtype;
begin
  if p_institution_id is null then
    raise exception 'institution_id is required for invite lease claim' using errcode = '22023';
  end if;
  if v_email is null then
    raise exception 'normalized_email is required for invite lease claim' using errcode = '22023';
  end if;

  insert into public.student_auth_invite_leases as l (
    institution_id,
    normalized_email,
    status,
    lease_token,
    lease_expires_at,
    reclaimed_from,
    previous_updated_at,
    updated_at
  )
  values (
    p_institution_id,
    v_email,
    'IN_FLIGHT',
    v_token,
    v_expires,
    null,
    null,
    v_now
  )
  on conflict (institution_id, normalized_email) do update
    set status = 'IN_FLIGHT',
        lease_token = excluded.lease_token,
        lease_expires_at = excluded.lease_expires_at,
        reclaimed_from = case
          when l.status = 'IN_FLIGHT' then 'EXPIRED_IN_FLIGHT'
          else l.status
        end,
        previous_updated_at = l.updated_at,
        updated_at = excluded.updated_at
    where
      l.status = 'FAILED'
      or (
        l.status = 'IN_FLIGHT'
        and coalesce(l.lease_expires_at, '-infinity'::timestamptz) <= v_now
      )
      or (
        l.status in ('SENT', 'AMBIGUOUS')
        and coalesce(l.cooldown_until, '-infinity'::timestamptz) <= v_now
      )
  returning l.lease_token, l.lease_expires_at, l.reclaimed_from, l.previous_updated_at
    into v_claimed_token, v_claimed_expires, v_reclaimed_from, v_previous_updated_at;

  if found and v_claimed_token is not null then
    outcome := 'CLAIMED';
    lease_token := v_claimed_token;
    retry_until := v_claimed_expires;
    retry_after_seconds := 0;
    reclaimed_from := v_reclaimed_from;
    previous_updated_at := v_previous_updated_at;
    return next;
    return;
  end if;

  select l.*
    into v_existing
  from public.student_auth_invite_leases as l
  where l.institution_id = p_institution_id
    and l.normalized_email = v_email;

  if not found then
    outcome := 'IN_FLIGHT';
    lease_token := null;
    retry_until := v_expires;
    retry_after_seconds := 1;
    reclaimed_from := null;
    previous_updated_at := null;
    return next;
    return;
  end if;

  if v_existing.status = 'IN_FLIGHT' then
    outcome := 'IN_FLIGHT';
    lease_token := null;
    retry_until := coalesce(v_existing.lease_expires_at, v_now + interval '1 second');
    retry_after_seconds := greatest(
      1,
      ceil(extract(epoch from (coalesce(v_existing.lease_expires_at, v_now + interval '1 second') - v_now)))::integer
    );
    reclaimed_from := null;
    previous_updated_at := null;
    return next;
    return;
  end if;

  if v_existing.status = 'AMBIGUOUS' then
    outcome := 'AMBIGUOUS_HOLD';
    lease_token := null;
    retry_until := coalesce(v_existing.cooldown_until, v_now + interval '1 second');
    retry_after_seconds := greatest(
      1,
      ceil(extract(epoch from (coalesce(v_existing.cooldown_until, v_now + interval '1 second') - v_now)))::integer
    );
    reclaimed_from := null;
    previous_updated_at := null;
    return next;
    return;
  end if;

  if v_existing.status = 'SENT' then
    outcome := 'COOLDOWN_ACTIVE';
    lease_token := null;
    retry_until := coalesce(v_existing.cooldown_until, v_now + interval '1 second');
    retry_after_seconds := greatest(
      1,
      ceil(extract(epoch from (coalesce(v_existing.cooldown_until, v_now + interval '1 second') - v_now)))::integer
    );
    reclaimed_from := null;
    previous_updated_at := null;
    return next;
    return;
  end if;

  outcome := 'IN_FLIGHT';
  lease_token := null;
  retry_until := v_now + interval '1 second';
  retry_after_seconds := 1;
  reclaimed_from := null;
  previous_updated_at := null;
  return next;
end;
$$;

revoke all on function public.claim_student_auth_invite_lease(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_student_auth_invite_lease(uuid, text, integer) to service_role;

create or replace function public.finalize_student_auth_invite_lease(
  p_institution_id uuid,
  p_normalized_email text,
  p_lease_token uuid,
  p_outcome text,
  p_cooldown_seconds integer default 300
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
#variable_conflict use_column
declare
  v_email text := nullif(lower(btrim(coalesce(p_normalized_email, ''))), '');
  v_now timestamptz := pg_catalog.now();
  v_cooldown integer := greatest(0, least(coalesce(p_cooldown_seconds, 300), 3600));
begin
  if p_institution_id is null or v_email is null or p_lease_token is null then
    raise exception 'institution_id, normalized_email, and lease_token are required' using errcode = '22023';
  end if;
  if p_outcome not in ('SENT', 'FAILED', 'AMBIGUOUS') then
    raise exception 'invalid lease outcome' using errcode = '22023';
  end if;

  update public.student_auth_invite_leases as l
     set status = p_outcome,
         lease_token = null,
         lease_expires_at = null,
         sent_at = case when p_outcome = 'SENT' then v_now else l.sent_at end,
         cooldown_until = case
           when p_outcome = 'SENT' then v_now + pg_catalog.make_interval(secs => v_cooldown)
           when p_outcome = 'AMBIGUOUS' then v_now + pg_catalog.make_interval(secs => greatest(30, v_cooldown))
           else null
         end,
         last_outcome = p_outcome,
         reclaimed_from = null,
         previous_updated_at = null,
         updated_at = v_now
   where l.institution_id = p_institution_id
     and l.normalized_email = v_email
     and l.lease_token = p_lease_token
     and l.status = 'IN_FLIGHT';

  return found;
end;
$$;

revoke all on function public.finalize_student_auth_invite_lease(uuid, text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.finalize_student_auth_invite_lease(uuid, text, uuid, text, integer) to service_role;
