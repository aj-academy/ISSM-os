# WhatsApp — environment and operations notes

Companion to `.env.example` and `whatsapp-production-release-runbook.md`.

## Product separation

| Role | WhatsApp behaviour |
|------|--------------------|
| Counsellor / sales | External **Open WhatsApp** (`wa.me`) + **Call** (`tel:`). CRM logs “opened”, call outcomes, notes, follow-ups. No native inbox. |
| Lead Ops | Channels, Journeys, Ops, Diagnostics, optional Cloud API inbox. |

Automated institutional messages use Meta Cloud API only after consent, approved templates, and `live_enabled` under change control.

## Environment variables (names only)

| Name | Role |
|------|------|
| `NEXT_PUBLIC_APP_URL` | Public HTTPS origin for Meta webhook callback |
| `NEXT_PUBLIC_SUPABASE_URL` / publishable key | App project binding (QA vs Production) |
| `SUPABASE_SECRET_KEY` | Workers + webhooks |
| `CRON_SECRET` | Internal worker auth |
| `ADMISSIONS_SECRETS_ENCRYPTION_KEY` | AES-256-GCM for channel secrets |
| `ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST` | Exact E.164 diagnostic handsets |

Meta credential **names** stored encrypted in DB (not env): `access_token`, `verify_token`, `app_secret`.  
Config names: `phone_number_id`, `waba_id`, `graph_api_version`, `live_enabled`.

## QA-only configuration

1. Bind app + workers to QA Supabase (`wfjfqrhrvfxhtehipnwv`).
2. Keep `live_enabled=false` and journeys disabled.
3. Use QA encryption key consistent with any existing QA secret rows.
4. Subscribe Meta webhooks only to a QA/public HTTPS host when credentials exist.
5. Never point QA workers or Meta at Production.

## Kill switch and journeys

- `live_enabled=false` blocks Meta sends (fail closed).
- Ops monitoring can force kill switch **OFF** only.
- Journey enablement requires Lead Ops + approved `whatsapp_template_name`.
