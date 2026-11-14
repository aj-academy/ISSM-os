# ISSM Website Lead Bridge (lead capture only)

Version **1.1.0**

Client scope: **Website → Admissions CRM leads only**.

| In scope | Out of scope |
| --- | --- |
| Forminator 2313 / 2255 → Lead API (WP connector) | Applications API |
| `applicationprocess.php` → Lead API (this bridge) | Camspay / payment callbacks |
| Idempotent lead create/dedupe | Fee changes, payment reconciliation |

## PHP registration path

1. Keep existing `applicationprocess.php` validation + `applied_students` INSERT + Camspay redirect.
2. After INSERT, call `issm_lead_bridge_forward($_POST, $applicationRefNo)`.
3. Never wait on payment success; never block payment redirect on CRM failure.
4. Do **not** also forward from `camsuccess.php` (avoids duplicate lead attempts; payment unchanged).

## Programme-neutral capture (default)

CRM `admission_leads.programme_id` is nullable; lead UI shows **Undecided**.

| Website value | CRM handling |
| --- | --- |
| `location2=Malaysia` | `campus=Malaysia` + message university interest — **no** invented programme_code |
| `location2=Alagappa` | `campus=Alagappa` + message university interest — **no** invented programme_code |
| Forminator `one` (MBA) | Message `Programme interest: MBA` — programme_id null unless Admissions maps a real code |
| Forminator 2255 | Brochure enquiry; programme unassigned |

Do **not** assign synthetic QA codes (`QA_REVIEW_PROG`, etc.) as if they were real ISSM programmes.
`require_programme_code` defaults **false**. Set true only to force `held_mapping` until real codes exist.

## Staging

`staging/applicationprocess.lead-hook.snippet.php`

Config: `config.example.php` → outside web root; `ISSM_LEAD_BRIDGE_CONFIG`.

## Related packages

- WordPress: `integrations/wordpress-issm-forminator-connector/` (forms 2313, 2255 → Lead API)
- Legacy Applications bridge: `integrations/php-issm-application-bridge/` — **not used for lead-only scope**
