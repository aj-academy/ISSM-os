# WhatsApp Cloud API — Production release runbook (W1–W6)

**Status:** Documentation only. Do **not** run Production migrations from this document without explicit change-control approval.

**Draft PR:** #325 (`feature/admissions-whatsapp-cloud-api-complete`)  
**QA project:** `wfjfqrhrvfxhtehipnwv`  
**Production project:** `ulfpefapjpglqrqbmgxp`  
**Product model:** Institutional Cloud API = automated messages; counsellor sales = personal WhatsApp (`wa.me`) + `tel:` dialer.

---

## 1. Required Production migrations (dependency order)

Apply only after QA acceptance and written approval. Order is mandatory:

| Order | Migration | Purpose |
|------:|-----------|---------|
| Prereq | `20260927180000_admissions_communications_automation.sql` | Channels, secrets, jobs, templates |
| Prereq | `20261024140000_admission_staff_communication_grants.sql` | Staff grants |
| W1 | `20261111140000_admissions_whatsapp_security_foundation.sql` | Consent + cancel pending |
| W1b | `20261111150000_admissions_communication_channel_service_grants.sql` | service_role channel/secret grants |
| W3 | `20261111160100_admissions_whatsapp_inbound_conversations.sql` | Conversations, messages, webhook ledger (renamed off colliding `20261111160000`; see collision audit) |
| W4 | `20261111170000_admissions_whatsapp_inbox_foundation.sql` | Inbox assignment (optional UI; keep backend) |
| W5 | `20261111180000_admissions_whatsapp_journeys.sql` | Journey configs (**default disabled**) |
| W6 | `20261111190000_admissions_whatsapp_ops_monitoring.sql` | Ops alerts + sanitized webhook envelopes |

Do **not** apply unrelated pending migrations in the same change window unless separately approved.

---

## 2. Pre-deployment schema checks

On Production (read-only check):

1. Confirm prereq communications tables exist.
2. Confirm W1–W6 versions are **absent** before apply (or present exactly once after).
3. Confirm no destructive SQL in the WhatsApp wave (additive only).
4. Confirm `live_enabled` will remain false after channel rows exist.
5. Confirm journey rows install as `enabled=false`.

---

## 3. Encryption-key compatibility

| Variable | Rule |
|----------|------|
| `ADMISSIONS_SECRETS_ENCRYPTION_KEY` | Base64 **32 bytes**. Required to decrypt channel secrets **and** other Admissions integration envelopes. |

- Production must keep the **existing** Production key if any encrypted rows already exist.
- Never mint a new Production key without a coordinated re-encrypt plan.
- QA may use a QA-only key; never copy Production ciphertext into QA expecting decrypt success.

---

## 4. Backup and verified restore

Before Production apply:

1. Take a **restorable** database backup / PITR snapshot (not metadata-only JSON).
2. Record restore point ID and time.
3. Confirm restore drill ownership (who can restore, how long).
4. Metadata-only QA `.qa-recovery` files are **not** Production backups.

---

## 5. Preview vs Production isolation

| Concern | Requirement |
|---------|-------------|
| Supabase URL | Preview/QA → QA project only |
| `ADMISSIONS_APP_URL` / worker host | Must match the environment under test |
| Meta webhook URL | Never point Meta at Production until go-live |
| Secrets | Separate encrypted channel secrets per environment |
| `live_enabled` | false everywhere until explicit go-live |

---

## 6. Worker / cron routing

GitHub Actions workflow `admissions-workers.yml` posts to:

- `/api/internal/admissions-domain-event-worker`
- `/api/internal/admissions-communication-worker`

Requires `ADMISSIONS_APP_URL` + `CRON_SECRET` for that environment. Confirm Production workers do not still point at a preview host after cutover.

---

## 7. Feature flags / kill switches

| Control | Safe default | Notes |
|---------|--------------|-------|
| Channel `enabled` | false until webhook subscribed | Soft disable cancels pending WA jobs |
| `config.live_enabled` | **false** | Hard kill; Ops UI can only force OFF |
| Journey `enabled` | **false** | Enable only after approved Meta templates |
| Native inbox UI | Lead Ops only | Counsellors use `wa.me` |
| Diagnostic allowlist | empty = no diagnostic send | `ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST` |

---

## 8. Safe rollback / disable (no code rollback required for emergency stop)

1. Set WhatsApp channel `live_enabled=false` (Lead Ops / Channels or Ops kill switch).
2. Disable all WhatsApp journeys.
3. Optionally set channel `enabled=false` (stops webhook challenge acceptance for new subscriptions; review impact first).
4. Pause or re-point workers if sending must stop immediately.
5. Schema rollback of W1–W6 is **not** the first response — prefer disable flags. Full SQL down-migration requires a separate approved plan.

---

## 9. Webhook failure recovery

1. Confirm public HTTPS callback:  
   `https://{NEXT_PUBLIC_APP_URL}/api/webhooks/admissions/whatsapp/{institutionId}`
2. Verify Meta signature (`app_secret`) and verify token.
3. Use W6 ops dashboard: webhook failed / backlog metrics, sanitized envelope replay (Lead Ops).
4. Do not re-send student traffic while diagnosing; keep `live_enabled=false` if unsure.

---

## 10. Deployment verification checklist

- [ ] App build with W1–W6 code deployed
- [ ] Migrations applied once; ledger verified
- [ ] Encryption key decrypts a smoke channel secret write in a controlled window
- [ ] Webhook GET challenge succeeds
- [ ] `live_enabled=false`; journeys disabled
- [ ] Counsellor cannot see native inbox nav; can open `wa.me` + `tel:`
- [ ] Lead Ops can open Channels / Journeys / Ops / Diagnostics / optional inbox
- [ ] Workers authenticated with `CRON_SECRET`
- [ ] No Meta messages sent until separate go-live approval

---

## 11. Explicit go / no-go

**NO-GO** if any of:

- Restorable backup missing
- Encryption key uncertain
- Meta WABA / Phone Number ID ownership unverified
- BizMagnets ownership unresolved for the institutional number
- Webhook not HTTPS / signature failing
- Journeys or `live_enabled` flipped without approval

**GO (schema + code only)** when migrations + deploy complete with kill switches off.

**GO (live messaging)** is a **separate** approval after Meta credentials, templates, diagnostic allowlist smoke, and BizMagnets transition plan.
