-- ISSM College OS
-- R3 counsellor completion no longer requires recommendation.
-- Historical completed rows that already stored a recommendation remain valid.
-- R4 gains a nullable interest level. Agreed amount remains the completion proof.
-- This migration does not update, delete, or rewrite discussion rows or audit history.

alter table public.admission_counsellor_discussions
  drop constraint if exists admission_counsellor_discussions_completed_consistency_check;

alter table public.admission_counsellor_discussions
  add constraint admission_counsellor_discussions_completed_consistency_check check (
    (
      status = 'DRAFT'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'SCHEDULED'
      and scheduled_at is not null
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'CANCELLED'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'COMPLETED'
      and discussed_by is not null
      and discussed_at is not null
      and (
        coalesce(interest_level in ('HIGH', 'MEDIUM', 'LOW'), false)
        or length(btrim(coalesce(recommendation, ''))) > 0
      )
    )
  );

comment on column public.admission_counsellor_discussions.interest_level is
  'Counsellor discussion interest. New completions use HIGH, MEDIUM, or LOW. Older free-text values are retained.';

comment on column public.admission_counsellor_discussions.recommendation is
  'Historical counsellor recommendation. No longer required to complete a discussion.';

alter table public.admission_fee_discussions
  add column if not exists interest_level text;

alter table public.admission_fee_discussions
  drop constraint if exists admission_fee_discussions_interest_level_check;

alter table public.admission_fee_discussions
  add constraint admission_fee_discussions_interest_level_check check (
    interest_level is null
    or interest_level in ('HIGH', 'MEDIUM', 'LOW')
  );

comment on column public.admission_fee_discussions.interest_level is
  'Fee discussion note. Null on historical rows. Completion still requires agreed_amount; remarks are not payment proof.';
