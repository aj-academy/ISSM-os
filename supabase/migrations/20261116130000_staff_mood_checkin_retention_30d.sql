-- Staff mood check-in: 30-day retention enforcement.
-- Additive only. Does not alter Auth, Admissions, Email, WhatsApp, or session tables.
-- Deletes expired rows (including comments) via a service_role-only purge RPC.
-- Aggregate RPC clamped to the retained window so expired rows never appear in reports.
-- Do NOT apply to Production without explicit approval.

begin;

create or replace function public.staff_mood_checkin_institution_summary(
  p_from date,
  p_to date
)
returns table (
  checkin_date date,
  submitted_count bigint,
  skipped_count bigint,
  mood_1_count bigint,
  mood_2_count bigint,
  mood_3_count bigint,
  mood_4_count bigint,
  mood_5_count bigint,
  avg_mood numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_institution uuid;
  v_from date := p_from;
  v_to date := p_to;
  v_timezone text;
  v_today date;
  v_retained_from date;
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'STAFF_MOOD_SUMMARY_FORBIDDEN' using errcode = '42501';
  end if;

  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'STAFF_MOOD_SUMMARY_FORBIDDEN' using errcode = '42501';
  end if;

  if v_from is null or v_to is null or v_to < v_from then
    raise exception 'STAFF_MOOD_SUMMARY_BAD_RANGE' using errcode = '22023';
  end if;

  if (v_to - v_from) > 93 then
    raise exception 'STAFF_MOOD_SUMMARY_RANGE_TOO_LARGE' using errcode = '22023';
  end if;

  select nullif(btrim(timezone), '')
  into v_timezone
  from public.institutions
  where id = v_institution;

  begin
    v_today := (timezone(coalesce(v_timezone, 'Asia/Kolkata'), now()))::date;
  exception
    when others then
      v_today := (timezone('Asia/Kolkata', now()))::date;
  end;

  -- Approved retention: responses older than 30 local calendar days are not reportable.
  v_retained_from := v_today - 30;
  if v_from < v_retained_from then
    v_from := v_retained_from;
  end if;
  if v_to < v_from then
    return;
  end if;

  return query
  select
    c.checkin_date,
    count(*) filter (where c.response_status = 'SUBMITTED')::bigint as submitted_count,
    count(*) filter (where c.response_status = 'SKIPPED')::bigint as skipped_count,
    count(*) filter (where c.mood_score = 1)::bigint as mood_1_count,
    count(*) filter (where c.mood_score = 2)::bigint as mood_2_count,
    count(*) filter (where c.mood_score = 3)::bigint as mood_3_count,
    count(*) filter (where c.mood_score = 4)::bigint as mood_4_count,
    count(*) filter (where c.mood_score = 5)::bigint as mood_5_count,
    round(
      avg(c.mood_score::numeric) filter (where c.response_status = 'SUBMITTED'),
      2
    ) as avg_mood
  from public.staff_mood_checkins c
  where c.institution_id = v_institution
    and c.checkin_date >= v_from
    and c.checkin_date <= v_to
    and c.checkin_date >= v_retained_from
  group by c.checkin_date
  order by c.checkin_date asc;
end;
$$;

comment on function public.staff_mood_checkin_institution_summary(date, date) is
  'Institution-scoped mood aggregates only. Clamped to 30-day retention. No individual responses.';

-- Service-role purge: deletes only staff_mood_checkins older than retention, per institution TZ.
-- Never touches other tables. Authenticated/anon cannot execute.
create or replace function public.staff_mood_checkin_purge_expired(
  p_retention_days integer default 30,
  p_limit integer default 500
)
returns table (
  institution_id uuid,
  cutoff_date date,
  deleted_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_days integer := greatest(coalesce(p_retention_days, 30), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 2000);
  v_inst record;
  v_timezone text;
  v_today date;
  v_cutoff date;
  v_deleted bigint;
  v_remaining integer := v_limit;
begin
  if v_remaining <= 0 then
    return;
  end if;

  for v_inst in
    select i.id, i.timezone
    from public.institutions i
    where exists (
      select 1
      from public.staff_mood_checkins c
      where c.institution_id = i.id
    )
    order by i.id
  loop
    exit when v_remaining <= 0;

    v_timezone := nullif(btrim(coalesce(v_inst.timezone, '')), '');
    begin
      v_today := (timezone(coalesce(v_timezone, 'Asia/Kolkata'), now()))::date;
    exception
      when others then
        v_today := (timezone('Asia/Kolkata', now()))::date;
    end;

    v_cutoff := v_today - v_days;

    with doomed as (
      select c.id
      from public.staff_mood_checkins c
      where c.institution_id = v_inst.id
        and c.checkin_date < v_cutoff
      order by c.checkin_date asc, c.id asc
      limit v_remaining
    ),
    deleted as (
      delete from public.staff_mood_checkins c
      using doomed d
      where c.id = d.id
        and c.institution_id = v_inst.id
        and c.checkin_date < v_cutoff
      returning c.id
    )
    select count(*)::bigint into v_deleted from deleted;

    v_remaining := v_remaining - coalesce(v_deleted, 0)::integer;

    if coalesce(v_deleted, 0) > 0 then
      institution_id := v_inst.id;
      cutoff_date := v_cutoff;
      deleted_count := v_deleted;
      return next;
    end if;
  end loop;
end;
$$;

revoke all on function public.staff_mood_checkin_purge_expired(integer, integer)
  from public, anon, authenticated;
grant execute on function public.staff_mood_checkin_purge_expired(integer, integer)
  to service_role;

comment on function public.staff_mood_checkin_purge_expired(integer, integer) is
  'Service-role only. Deletes staff_mood_checkins (incl. comments) older than retention days using each institution timezone. No other tables.';

commit;
