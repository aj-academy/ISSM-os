-- ISSM College OS
-- Vendor Directory: contact/company/website fields + invite audit on memberships.
-- Additive only. Does not hard-delete vendors or Auth identities.
-- Invite statuses are honest: SENT = Auth invite API accepted; never DELIVERED
-- without provider/webhook evidence (not stored here).

-- ---------------------------------------------------------------------------
-- admission_vendors — contact & organisation fields
-- ---------------------------------------------------------------------------
alter table public.admission_vendors
  add column if not exists company_name text,
  add column if not exists website text,
  add column if not exists primary_contact_name text,
  add column if not exists mobile text,
  add column if not exists mobile_canonical text,
  add column if not exists notes text;

comment on column public.admission_vendors.company_name is
  'Optional organisation / company display name for Vendor Directory.';
comment on column public.admission_vendors.website is
  'Optional public website URL (validated in application).';
comment on column public.admission_vendors.primary_contact_name is
  'Primary vendor contact person (directory + portal profile).';
comment on column public.admission_vendors.mobile is
  'Display mobile as entered; mobile_canonical holds digits-only form.';
comment on column public.admission_vendors.mobile_canonical is
  'Canonical digits for search; mirrors admissions_canonical_mobile rules in app.';
comment on column public.admission_vendors.notes is
  'Internal Admissions notes; not shown to Vendor Portal users.';

create index if not exists admission_vendors_inst_mobile_canon_idx
  on public.admission_vendors (institution_id, mobile_canonical)
  where mobile_canonical is not null;

create index if not exists admission_vendors_inst_contact_email_idx
  on public.admission_vendors (institution_id, lower(contact_email))
  where contact_email is not null;

-- ---------------------------------------------------------------------------
-- admission_vendor_memberships — invite attempt audit (no secrets)
-- ---------------------------------------------------------------------------
alter table public.admission_vendor_memberships
  add column if not exists invite_email text,
  add column if not exists invite_status text not null default 'NOT_SENT',
  add column if not exists invite_requested_at timestamptz,
  add column if not exists invite_requested_by uuid references public.users (id) on delete set null,
  add column if not exists last_invite_attempt_at timestamptz,
  add column if not exists last_invite_error text,
  add column if not exists invite_accepted_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_vendor_memberships_invite_status_check'
  ) then
    alter table public.admission_vendor_memberships
      add constraint admission_vendor_memberships_invite_status_check
      check (invite_status in ('NOT_SENT', 'SENDING', 'SENT', 'FAILED', 'ACCEPTED'));
  end if;
end $$;

comment on column public.admission_vendor_memberships.invite_status is
  'NOT_SENT | SENDING | SENT | FAILED | ACCEPTED. SENT = Auth invite API success, not mailbox delivery.';
comment on column public.admission_vendor_memberships.last_invite_error is
  'Safe failure reason only; never secrets, reset tokens, or SMTP credentials.';
