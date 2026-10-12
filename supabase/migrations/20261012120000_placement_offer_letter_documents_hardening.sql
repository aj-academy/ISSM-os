-- Proposed follow-up. Do not apply until explicitly approved.
-- Does not modify 20261010130000_placement_offers_letter_and_drive_roster.sql.
-- Does not change storage bucket MIME types or storage policies.
--
-- Compatible with the current application:
--   - Letter history writes use the service role, which has BYPASSRLS.
--     FORCE ROW LEVEL SECURITY does not block that role.
--   - Letter history reads use the authenticated client and the existing
--     operator policy, which remains in place.
--   - Upload clears is_current on the previous row, then inserts one current
--     row. The partial unique index matches that order. The history table is
--     empty in production, so creating the index does not rewrite letter files.

alter table public.placement_offer_letter_documents force row level security;

revoke all on table public.placement_offer_letter_documents from anon, public;

create unique index if not exists placement_offer_letter_docs_one_current_idx
  on public.placement_offer_letter_documents (offer_id)
  where is_current;
