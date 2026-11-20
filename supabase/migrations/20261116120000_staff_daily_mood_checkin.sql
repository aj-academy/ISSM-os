-- Staff daily mood check-in (optional wellbeing prompt).
-- One response per staff member / institution / local calendar day.
-- Individual mood rows stay private to the submitting user by default.
-- Management sees aggregates only via a dedicated RPC (no user_id / comments).
-- Prepared for isolated QA. Do NOT apply to Production without explicit approval.
-- Mood scores must never be used as performance ratings or permission inputs.

begin;

create table if not exists public.staff_mood_checkins (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  user_id uuid not null references public.users (id) on delete restrict,
  checkin_date date not null,
  response_status text not null
    check (response_status in ('SUBMITTED', 'SKIPPED')),
  mood_score smallint
    check (mood_score is null or (mood_score >= 1 and mood_score <= 5)),
  comment text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint staff_mood_checkins_one_per_day_uidx
    unique (institution_id, user_id, checkin_date),
  constraint staff_mood_checkins_status_score_chk check (
    (response_status = 'SKIPPED' and mood_score is null and comment is null)
    or (response_status = 'SUBMITTED' and mood_score between 1 and 5)
  ),
  constraint staff_mood_checkins_comment_len_chk check (
    comment is null or char_length(comment) <= 500
  )
);

create index if not exists staff_mood_checkins_institution_date_idx
  on public.staff_mood_checkins (institution_id, checkin_date);

create index if not exists staff_mood_checkins_user_date_idx
  on public.staff_mood_checkins (institution_id, user_id, checkin_date desc);

comment on table public.staff_mood_checkins is
  'Optional staff daily mood check-in. Private to submitter; aggregates only for authorized managers.';

revoke all on table public.staff_mood_checkins from public, anon, authenticated;
-- Append-only for the owner: no update/delete table privileges for authenticated.
grant select, insert on table public.staff_mood_checkins to authenticated;

alter table public.staff_mood_checkins enable row level security;
alter table public.staff_mood_checkins force row level security;

-- Own rows only — never expose individual responses to peers or managers via table SELECT.
create policy staff_mood_checkins_select_own
on public.staff_mood_checkins
for select
to authenticated
using (
  public.current_app_user_is_active()
  and user_id = public.current_app_user_id()
  and institution_id = public.current_app_user_institution_id()
);

create policy staff_mood_checkins_insert_own
on public.staff_mood_checkins
for insert
to authenticated
with check (
  public.current_app_user_is_active()
  and user_id = public.current_app_user_id()
  and institution_id = public.current_app_user_institution_id()
);

-- No update/delete policies for authenticated clients (duplicate prevention + immutability).

-- Aggregate-only institution summary for authorized platform admins.
-- Intentionally omits user_id, comment, and any row-level identifiers.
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

  -- Cap range to 93 days to keep reporting bounded.
  if (v_to - v_from) > 93 then
    raise exception 'STAFF_MOOD_SUMMARY_RANGE_TOO_LARGE' using errcode = '22023';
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
  group by c.checkin_date
  order by c.checkin_date asc;
end;
$$;

revoke all on function public.staff_mood_checkin_institution_summary(date, date)
  from public, anon;
grant execute on function public.staff_mood_checkin_institution_summary(date, date)
  to authenticated;

comment on function public.staff_mood_checkin_institution_summary(date, date) is
  'Institution-scoped mood aggregates only. No individual responses, comments, or user ids.';

commit;
