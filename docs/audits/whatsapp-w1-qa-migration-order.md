# WhatsApp W1 + channel grants — QA apply order (not applied yet)

Branch: `feature/admissions-whatsapp-cloud-api-complete`  
QA project: `wfjfqrhrvfxhtehipnwv`  
Production: `ulfpefapjpglqrqbmgxp` — **do not apply here without a separate production release.**

## Migrations (in timestamp order)

1. `20261111140000_admissions_whatsapp_security_foundation.sql`  
   - Creates `admission_whatsapp_consent` + RLS  
   - Creates `admissions_cancel_pending_whatsapp_jobs` (service_role EXECUTE)  
   - Grants consent table to `authenticated` and `service_role`  
2. `20261111150000_admissions_communication_channel_service_grants.sql`  
   - `GRANT SELECT` on `admission_communication_channels` → `service_role`  
   - `GRANT SELECT, INSERT, UPDATE` on `admission_communication_channel_secrets` → `service_role`  
   - No anon/authenticated changes; RLS untouched  

## Recommended QA apply sequence

1. Confirm `.env.local` host is QA only.  
2. Apply **140000** then **150000** (or both in one `db push` / ordered migrate).  
3. Re-probe: `SELECT` on channels/secrets as service_role must succeed; consent table must exist.  
4. Do **not** set WhatsApp `live_enabled` or send Meta traffic.  

## Encryption key note

- This worktree minted a **new** QA `ADMISSIONS_SECRETS_ENCRYPTION_KEY` because no QA worktree had one configured.  
- Channel secret rows could not be inventoried before grants (`42501`).  
- After grants: if encrypted envelopes already exist and fail to decrypt, **stop** — recover the original key; do not overwrite secret payloads.  
- If no envelopes (or only plaintext legacy), the new QA key is safe for **future** WhatsApp secret writes.  

## Rollback

- Grants: `REVOKE ALL ON … FROM service_role` for the two channel tables (returns to prior 42501 behaviour; authenticated Lead Ops path unchanged).  
- W1: drop function `admissions_cancel_pending_whatsapp_jobs`; drop table `admission_whatsapp_consent` (only if empty / approved). Prefer forward-fix over drop in shared QA.  
