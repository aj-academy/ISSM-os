-- Email diagnostics: per-job max_attempts + DIAGNOSTIC trigger source.
-- QA diagnostic jobs set max_attempts=1 so workers never schedule a second send.

alter table public.admission_communication_jobs
  add column if not exists max_attempts integer null;

alter table public.admission_communication_jobs
  drop constraint if exists admission_communication_jobs_max_attempts_check;

alter table public.admission_communication_jobs
  add constraint admission_communication_jobs_max_attempts_check
  check (max_attempts is null or (max_attempts >= 1 and max_attempts <= 12));

comment on column public.admission_communication_jobs.max_attempts is
  'Optional per-job attempt ceiling. Null uses the worker global default (6). Diagnostic QA jobs use 1.';

alter table public.admission_communication_jobs
  drop constraint if exists admission_communication_jobs_trigger_check;

alter table public.admission_communication_jobs
  add constraint admission_communication_jobs_trigger_check check (
    trigger_source in ('AUTOMATION', 'MANUAL', 'REMINDER', 'DIAGNOSTIC')
  );

-- Claim: effective max = coalesce(job.max_attempts, p_max_attempts, 6)
create or replace function public.admissions_claim_communication_jobs(
  p_limit integer default 25,
  p_max_attempts integer default 6,
  p_stale_seconds integer default 600
)
returns setof public.admission_communication_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_default_max integer := greatest(coalesce(p_max_attempts, 6), 1);
  v_stale interval := make_interval(secs => greatest(coalesce(p_stale_seconds, 600), 60));
begin
  update public.admission_communication_jobs j
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = null,
      last_error_category = 'ATTEMPTS_EXHAUSTED',
      last_error_message = 'Processing abandoned after the maximum number of attempts'
  where j.status = 'PROCESSING'
    and j.attempt_count - j.retry_attempt_base >= greatest(coalesce(j.max_attempts, v_default_max), 1)
    and j.updated_at < now() - v_stale;

  return query
  with candidates as (
    select j.id
    from public.admission_communication_jobs j
    where j.attempt_count - j.retry_attempt_base < greatest(coalesce(j.max_attempts, v_default_max), 1)
      and j.scheduled_for <= now()
      and (
        j.status = 'PENDING'
        or (j.status = 'FAILED' and j.next_attempt_at is not null and j.next_attempt_at <= now())
        or (j.status = 'PROCESSING' and j.updated_at < now() - v_stale)
      )
    order by j.scheduled_for, j.id
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update skip locked
  )
  update public.admission_communication_jobs j
  set status = 'PROCESSING',
      attempt_count = j.attempt_count + 1,
      next_attempt_at = null,
      claim_token = gen_random_uuid(),
      updated_at = now()
  from candidates c
  where j.id = c.id
  returning j.*;
end;
$$;

create or replace function public.admissions_fail_communication_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_retryable boolean,
  p_error_category text,
  p_error_message text,
  p_max_attempts integer default 6
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_default_max integer := greatest(coalesce(p_max_attempts, 6), 1);
  v_category text := case
    when p_error_category in (
      'PROVIDER_ERROR', 'RATE_LIMITED', 'AUTH_ERROR', 'INVALID_DATA',
      'CONFIG_ERROR', 'INTERNAL_ERROR', 'PERMANENT_FAILURE'
    ) then p_error_category
    else 'INTERNAL_ERROR'
  end;
begin
  update public.admission_communication_jobs j
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = case
        when coalesce(p_retryable, false)
             and j.attempt_count - j.retry_attempt_base < greatest(coalesce(j.max_attempts, v_default_max), 1)
          then now() + make_interval(
            secs => least(60 * power(2, greatest(j.attempt_count - j.retry_attempt_base - 1, 0)), 3600)
          )
        else null
      end,
      last_error_category = case
        when coalesce(p_retryable, false)
             and j.attempt_count - j.retry_attempt_base >= greatest(coalesce(j.max_attempts, v_default_max), 1)
          then 'ATTEMPTS_EXHAUSTED'
        else v_category
      end,
      last_error_message = left(coalesce(p_error_message, ''), 500),
      updated_at = now()
  where j.id = p_job_id
    and j.status = 'PROCESSING'
    and j.claim_token = p_claim_token;
  return found;
end;
$$;

revoke all on function public.admissions_claim_communication_jobs(integer, integer, integer)
  from public, anon, authenticated;
revoke all on function public.admissions_fail_communication_job(uuid, uuid, boolean, text, text, integer)
  from public, anon, authenticated;

grant execute on function public.admissions_claim_communication_jobs(integer, integer, integer)
  to service_role;
grant execute on function public.admissions_fail_communication_job(uuid, uuid, boolean, text, text, integer)
  to service_role;
