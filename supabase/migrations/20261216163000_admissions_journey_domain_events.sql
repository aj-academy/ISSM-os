-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 7: Idempotent Domain Events)
--
-- Reuses existing admission_domain_events transactional outbox & async workers.
-- Never sends emails synchronously inside business transactions.
-- Never enables Production automation rules.
-- =============================================================================

do $$
begin
  if to_regclass('public.admission_domain_events') is not null then
    alter table public.admission_domain_events
      drop constraint if exists admission_domain_events_type_check;
    alter table public.admission_domain_events
      add constraint admission_domain_events_type_check check (
        event_type in (
          'LEAD_CREATED','LEAD_ASSIGNED','LEAD_REASSIGNED','LEAD_QUALIFIED','LEAD_CONVERTED',
          'APPLICATION_CREATED','APPLICATION_INVITED','APPLICATION_STARTED','APPLICATION_SUBMITTED',
          'APPLICATION_DOCUMENTS_REQUIRED',
          'DOCUMENT_UPLOADED','DOCUMENT_UNDER_REVIEW','DOCUMENT_VERIFIED','DOCUMENT_REJECTED','DOCUMENT_REUPLOAD_REQUIRED',
          'ELIGIBILITY_REVIEW_STARTED','ELIGIBILITY_DECIDED',
          'ASSESSMENT_SCHEDULED','ASSESSMENT_RESCHEDULED','ASSESSMENT_COMPLETED','ASSESSMENT_PASSED','ASSESSMENT_FAILED','ASSESSMENT_CANCELLED',
          'INTERVIEW_SCHEDULED','INTERVIEW_RESCHEDULED','INTERVIEW_STARTED','INTERVIEW_COMPLETED','INTERVIEW_CANCELLED','INTERVIEW_NO_SHOW',
          'COUNSELLOR_DISCUSSION_SCHEDULED','COUNSELLOR_DISCUSSION_RESCHEDULED',
          'CAMPUS_VISIT_SCHEDULED','CAMPUS_VISIT_RESCHEDULED','CAMPUS_VISIT_CANCELLED',
          'FEE_DISCUSSION_SCHEDULED','FEE_DISCUSSION_RESCHEDULED',
          'BOOKING_PAYMENT_VERIFIED','BOOKING_PAYMENT_REJECTED',
          'SELECTION_RECORDED','SELECTION_SELECTED','SELECTION_WAITLISTED','SELECTION_REJECTED','SELECTION_HOLD',
          'OFFER_CREATED','OFFER_ISSUED','OFFER_REISSUED','OFFER_ACCEPTED','OFFER_DECLINED','OFFER_EXPIRED','OFFER_WITHDRAWN',
          'ADMISSION_CONFIRMED','ADMISSION_CANCELLED',
          'STUDENT_HANDOVER_STARTED','STUDENT_HANDOVER_COMPLETED','STUDENT_HANDOVER_NEEDS_REVIEW','STUDENT_HANDOVER_FAILED',
          'REMINDER_DUE'
        )
      );
  end if;
end $$;

create or replace function public.admission_booking_payments_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
  v_event_key text;
begin
  if tg_op = 'UPDATE' and old.verification_status is distinct from new.verification_status then
    if new.verification_status = 'VERIFIED' then
      v_event_type := 'BOOKING_PAYMENT_VERIFIED';
    elsif new.verification_status = 'REJECTED' then
      v_event_type := 'BOOKING_PAYMENT_REJECTED';
    else
      return new;
    end if;

    v_event_key := v_event_type || ':' || new.id::text || ':' || coalesce(new.verified_at::text, now()::text);

    perform public.admissions_emit_domain_event(
      new.institution_id,
      v_event_type,
      'ADMISSION_APPLICATION',
      new.application_id,
      v_event_key,
      jsonb_build_object(
        'booking_payment_id', new.id,
        'application_id', new.application_id,
        'amount_received', new.amount_received,
        'currency_code', new.currency_code,
        'payment_mode', new.payment_mode,
        'transaction_reference', new.transaction_reference,
        'verification_status', new.verification_status
      )
    );
  end if;

  return new;
end;
$$;

revoke all on function public.admission_booking_payments_emit_domain_events()
  from public, anon, authenticated;

drop trigger if exists admission_booking_payments_emit_domain_events_trg
  on public.admission_booking_payments;
create trigger admission_booking_payments_emit_domain_events_trg
  after update of verification_status on public.admission_booking_payments
  for each row
  execute function public.admission_booking_payments_emit_domain_events();

create or replace function public.admission_campus_visit_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
  v_event_key text;
begin
  if new.campus_visit_status = 'SCHEDULED'
     and new.campus_visit_scheduled_at is not null
     and (
       tg_op = 'INSERT'
       or old.campus_visit_status is distinct from 'SCHEDULED'
       or old.campus_visit_scheduled_at is distinct from new.campus_visit_scheduled_at
     )
  then
    v_event_type := case
      when tg_op = 'UPDATE' and old.campus_visit_status = 'SCHEDULED' then 'CAMPUS_VISIT_RESCHEDULED'
      else 'CAMPUS_VISIT_SCHEDULED'
    end;
    v_event_key := v_event_type || ':' || new.id::text || ':' || new.campus_visit_scheduled_at::text;

    perform public.admissions_emit_domain_event(
      new.institution_id,
      v_event_type,
      'ADMISSION_COUNSELLOR_DISCUSSION',
      new.id,
      v_event_key,
      jsonb_build_object(
        'application_id', new.application_id,
        'campus_visit_scheduled_at', new.campus_visit_scheduled_at,
        'parent_participated', new.parent_participated
      )
    );
  elsif tg_op = 'UPDATE'
     and old.campus_visit_status = 'SCHEDULED'
     and new.campus_visit_status = 'CANCELLED'
  then
    v_event_key := 'CAMPUS_VISIT_CANCELLED:' || new.id::text || ':' || coalesce(new.updated_at::text, now()::text);
    perform public.admissions_emit_domain_event(
      new.institution_id,
      'CAMPUS_VISIT_CANCELLED',
      'ADMISSION_COUNSELLOR_DISCUSSION',
      new.id,
      v_event_key,
      jsonb_build_object('application_id', new.application_id)
    );
  end if;

  return new;
end;
$$;

revoke all on function public.admission_campus_visit_emit_domain_events()
  from public, anon, authenticated;

drop trigger if exists admission_campus_visit_emit_domain_events_trg
  on public.admission_counsellor_discussions;
create trigger admission_campus_visit_emit_domain_events_trg
  after insert or update of campus_visit_status, campus_visit_scheduled_at
  on public.admission_counsellor_discussions
  for each row
  execute function public.admission_campus_visit_emit_domain_events();
