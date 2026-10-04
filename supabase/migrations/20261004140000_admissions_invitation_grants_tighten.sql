-- Match foundation grant intent: authenticated may select/insert/update only.
-- RLS remains FORCE'd; no DELETE policy exists.

revoke delete, truncate, references, trigger on table public.admission_application_invitations from authenticated;
grant select, insert, update on table public.admission_application_invitations to authenticated;
