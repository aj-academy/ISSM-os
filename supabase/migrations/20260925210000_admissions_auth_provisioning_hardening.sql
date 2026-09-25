-- ISSM College OS
-- Admissions: Auth provisioning hardening / orphan recovery for student handover.
-- Additive only. Stacked on Phase 9 handover + post-handover cancellation.
--
-- Auth invite remains outside the PostgreSQL finalize transaction (Supabase Auth).
-- This migration makes handovers resumable: persist resolved auth user id without
-- requiring public.users yet, track attempts, and allow NEEDS_RETRY recovery.
-- Does NOT redesign register numbers, lead FKs, dashboards, or applicant portal.

-- ---------------------------------------------------------------------------
-- Status: add NEEDS_RETRY for recoverable provisioning / finalize failures
-- ---------------------------------------------------------------------------
alter table public.admission_student_handovers
  drop constraint if exists admission_student_handovers_status_check;

alter table public.admission_student_handovers
  add constraint admission_student_handovers_status_check check (
    status in ('PENDING', 'COMPLETED', 'FAILED', 'NEEDS_REVIEW', 'NEEDS_RETRY')
  );

-- Persist Auth user id even when public.users trigger is delayed (no FK).
-- Canonical user_id (FK to public.users) is set once the app user row exists.
alter table public.admission_student_handovers
  add column if not exists resolved_user_id uuid;

alter table public.admission_student_handovers
  add column if not exists attempt_count integer not null default 0;

alter table public.admission_student_handovers
  add column if not exists last_attempt_at timestamptz;

comment on column public.admission_student_handovers.resolved_user_id is
  'Auth/app user id resolved during provisioning. May be set before public.users exists. Not a second identity.';
comment on column public.admission_student_handovers.attempt_count is
  'Number of handover / provisioning attempts including the current one.';
comment on column public.admission_student_handovers.last_attempt_at is
  'Timestamp of the most recent handover or retry attempt.';

create index if not exists admission_student_handovers_retry_idx
  on public.admission_student_handovers (institution_id, status, last_attempt_at desc)
  where status in ('PENDING', 'FAILED', 'NEEDS_RETRY', 'NEEDS_REVIEW');

-- Backfill resolved_user_id from user_id where already linked
update public.admission_student_handovers
set resolved_user_id = user_id
where user_id is not null
  and resolved_user_id is null;
