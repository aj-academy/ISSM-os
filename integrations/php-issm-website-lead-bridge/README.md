# ISSM Website Lead Bridge (lead capture only)

Version **1.0.0**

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

## Programme mapping

`location2` = `Malaysia` | `Alagappa`. Codes must come from Admissions.

Until mapped: outbox status **`held_mapping`** (not delivered, not discarded).
Release: `issm_lead_bridge_release_held_mappings()` after config update.

## Staging

`staging/applicationprocess.lead-hook.snippet.php`

Config: `config.example.php` → outside web root; `ISSM_LEAD_BRIDGE_CONFIG`.

## Related packages

- WordPress: `integrations/wordpress-issm-forminator-connector/` (forms 2313, 2255 → Lead API)
- Legacy Applications bridge: `integrations/php-issm-application-bridge/` — **not used for this lead-only client requirement**
