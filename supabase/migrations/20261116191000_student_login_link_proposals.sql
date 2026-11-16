-- Proposal store for linking two existing student Auth users.
-- No rows are inserted. No Auth users, passwords, or roles are changed.
-- Confirmation requires REGISTER_NUMBER evidence in application code.
-- Do not apply to Production or shared QA without owner approval.

create table if not exists public.student_login_link_proposals (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  canonical_user_id uuid not null references public.users (id) on delete restrict,
  legacy_user_id uuid not null references public.users (id) on delete restrict,
  student_profile_id uuid references public.student_profiles (id) on delete restrict,
  placement_identity_id uuid references public.placement_student_identities (id) on delete restrict,
  evidence text not null,
  status text not null default 'PROPOSED',
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references public.users (id) on delete restrict,
  access_grant_status text not null default 'NOT_GRANTED',
  constraint student_login_link_proposals_evidence_check
    check (evidence in ('REGISTER_NUMBER')),
  constraint student_login_link_proposals_status_check
    check (status in ('PROPOSED', 'CONFIRMED', 'REJECTED')),
  constraint student_login_link_proposals_grant_check
    check (access_grant_status in ('NOT_GRANTED', 'PENDING_RELEASE', 'RELEASED')),
  constraint student_login_link_proposals_distinct_users
    check (canonical_user_id <> legacy_user_id),
  constraint student_login_link_proposals_legacy_key unique (legacy_user_id)
);

comment on table public.student_login_link_proposals is
  'Staff-confirmed link between two student logins. Never auto-filled from name or email.';

alter table public.student_login_link_proposals enable row level security;
alter table public.student_login_link_proposals force row level security;

drop policy if exists student_login_link_proposals_select_gsa on public.student_login_link_proposals;
create policy student_login_link_proposals_select_gsa
on public.student_login_link_proposals
for select
to authenticated
using (
  public.is_global_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- No insert/update/delete policy for authenticated. Proposals stay empty until a reviewed server path exists.
revoke insert, update, delete on table public.student_login_link_proposals from authenticated, anon;
