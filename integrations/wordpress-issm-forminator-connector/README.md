# ISSM Forminator → Admissions CRM Connector

Install-ready WordPress plugin that forwards **Forminator** enquiry submissions to the ISSM public Website Lead API.

## Observed issm.in forms (public inspection 2026-11-11)

| Page | Forminator ID | CRM enquiry_type | Fields |
| --- | --- | --- | --- |
| Home popup | `2313` | `home_enquiry` (lead) | `name-1`, `email-1`, `phone-2`, `select-1` (MBA value `one`), consent `checkbox-1[]` |
| `/enquiry-form/` (“Download Admission Brochure”) | `2255` | `brochure_request` (lead) | `name-1`, `email-1`, `phone-1`, `textarea-1`, reCAPTCHA |

No live ISSM API call was present in public page HTML/JS at inspection time.

## Not covered by this Forminator connector

| Source | Why |
| --- | --- |
| `Application.php` → `applicationprocess.php` | Custom PHP formal application — use `integrations/php-issm-application-bridge/` + Application API |
| `registeredapplicantlist.php` / `getintouch_copy.php` / `broucher_entry_list.php` | Login-walled **admin list pages**, not submit endpoints; writers unverified without PHP source |
| Historical rows already in those PHP lists | Needs authorized one-time import after schema confirmation |

## Install (WordPress admin required)

1. Zip this folder as `issm-forminator-connector.zip` (or copy the folder into `wp-content/plugins/`).
2. In WP Admin → Plugins → Add New → Upload, install and activate.
3. Settings → **ISSM CRM Connector**:
   - API base URL (HTTPS ISSM app origin)
   - Institution UUID
   - Website API key from Admissions → Integrations → Website / API
   - Form IDs (`2313,2255` by default)
   - Programme map (`one=MBA`)
4. Enable forwarding only after QA credentials are confirmed.
5. Submit a **staging/QA** test enquiry (never Production without approval).

## Behaviour

- Hooks Forminator after entry save; does not replace forms or break confirmation UX.
- Secrets stay in `wp_options` (admin-only); never printed to frontend.
- Posts JSON to `POST {base}/api/public/admissions/leads/{institutionId}` with `X-ISSM-Lead-Key`.
- Enqueues a bounded outbox row before the HTTP call so transient failures are not lost.
- WP-Cron retries pending rows with exponential backoff, max 8 attempts.
- Auth/validation failures are not retried endlessly.

## Rotation

Paste a new API key in settings and save. Leave the field blank to keep the existing key.

## Not claimed

This package is **not** installed on issm.in by this repository change. Live connection requires WordPress admin access and an authorized QA end-to-end test.
