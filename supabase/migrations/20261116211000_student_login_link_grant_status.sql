-- Adds the release flag when 20261116191000 was created before this column.
-- Confirming a proposal sets PENDING_RELEASE. It does not grant module access.
-- Do not apply to Production or shared QA without owner approval.

alter table public.student_login_link_proposals
  add column if not exists access_grant_status text not null default 'NOT_GRANTED';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'student_login_link_proposals_grant_check'
  ) then
    alter table public.student_login_link_proposals
      add constraint student_login_link_proposals_grant_check
      check (access_grant_status in ('NOT_GRANTED', 'PENDING_RELEASE', 'RELEASED'));
  end if;
end $$;
