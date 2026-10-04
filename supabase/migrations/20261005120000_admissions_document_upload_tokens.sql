-- Admissions student document upload portal — secure upload tokens.
-- Additive / non-destructive. FORCE RLS. Only the SHA-256 hash of a token is
-- stored; the raw token exists only in the emailed link. Tokens are minted and
-- consumed exclusively by server code using the service role; authenticated
-- staff may read token metadata (never the raw token) but cannot write.

create table if not exists public.admission_document_upload_tokens (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  application_id uuid not null,
  applicant_id uuid not null,
  token_hash text not null,
  expires_at timestamptz not null,
  status text not null default 'PENDING',
  requested_document_type_ids uuid[],
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  constraint admission_document_upload_tokens_status_check check (
    status in ('PENDING', 'USED', 'REVOKED', 'EXPIRED')
  ),
  constraint admission_document_upload_tokens_hash_check check (
    token_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint admission_document_upload_tokens_expiry_check check (
    expires_at > created_at
  ),
  constraint admission_document_upload_tokens_app_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_document_upload_tokens_applicant_institution_fkey
    foreign key (applicant_id, institution_id)
    references public.admission_applicants (id, institution_id)
    on delete restrict
);

comment on table public.admission_document_upload_tokens is
  'Hashed bearer tokens for the public student document upload portal. Raw tokens are never stored.';

create unique index if not exists admission_document_upload_tokens_token_hash_uidx
  on public.admission_document_upload_tokens (token_hash);

create index if not exists admission_document_upload_tokens_application_idx
  on public.admission_document_upload_tokens (application_id, status, created_at desc);

create index if not exists admission_document_upload_tokens_inst_status_idx
  on public.admission_document_upload_tokens (institution_id, status, expires_at);

-- The applicant must be the applicant who owns the application.
create or replace function public.admission_document_upload_tokens_assert_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.admission_applications a
    where a.id = new.application_id
      and a.institution_id = new.institution_id
      and a.applicant_id = new.applicant_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: applicant does not belong to this application';
  end if;

  if tg_op = 'UPDATE' and (
    new.token_hash is distinct from old.token_hash
    or new.application_id is distinct from old.application_id
    or new.applicant_id is distinct from old.applicant_id
    or new.institution_id is distinct from old.institution_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: token identity is immutable';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_document_upload_tokens_assert_integrity()
  from public, anon, authenticated;

drop trigger if exists admission_document_upload_tokens_assert_integrity
  on public.admission_document_upload_tokens;
create trigger admission_document_upload_tokens_assert_integrity
before insert or update on public.admission_document_upload_tokens
for each row execute function public.admission_document_upload_tokens_assert_integrity();

alter table public.admission_document_upload_tokens enable row level security;
alter table public.admission_document_upload_tokens force row level security;
revoke all on table public.admission_document_upload_tokens from public, anon, authenticated;

-- Staff can read token metadata for their institution; there is intentionally
-- NO authenticated insert/update/delete policy or grant (service role only).
drop policy if exists admission_document_upload_tokens_staff_select
  on public.admission_document_upload_tokens;
create policy admission_document_upload_tokens_staff_select
  on public.admission_document_upload_tokens for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.admission_document_upload_tokens to authenticated;
