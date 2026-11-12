# ISSM PHP Application Bridge (Application.php → Application API)

Install-ready independent bridge for the public `Application.php` flow on issm.in.
**Original `Application.php` / `applicationprocess.php` source is NOT in the ISSM-os repository.**

Bridge version: **1.1.0**

## PHP writer mapping (actual status)

| Public / admin surface | Observed client behaviour | Actual PHP writer | In ISSM-os repo? | Bridge status |
| --- | --- | --- | --- | --- |
| `Application.php` | Form `#selectionForm` POSTs to `applicationprocess.php` | **`applicationprocess.php`** (path leak evidence only) | **NO** | Bridge ready; host must `include` after local save |
| `applicationprocess.php` | Server processor + PHPMailer | **Itself** (final writer for applications) | **NO — MISSING** | Cannot invent successful host install |
| `registeredapplicantlist.php` | Login-walled list | Likely same application insert path | **NO** | Not a separate submit writer |
| `getintouch.php` / `getintouch_copy.php` | Enquiry list UX | **UNKNOWN** custom writer | **NO — MISSING** | Out of scope until source obtained; WordPress Forminator covers brochure/enquiry pages separately |
| Brochure / `broucher_entry_list.php` | List UX; public brochure page may be Forminator `2255` | **UNKNOWN** for PHP list writer | **NO — MISSING** | WP connector handles Forminator; PHP list writer unverified |
| `check_duplicate.php` | AJAX email+mobile duplicate check | Separate AJAX endpoint | **NO** | Not an ISSM CRM writer |

**Do not assume a PHP page is the final form handler.** The public form page is not the writer; `applicationprocess.php` is.

## Critical product rule

This flow is a **formal application**, not a generic CRM enquiry lead.

- Do **not** POST Application.php submissions to `/api/public/admissions/leads/...` unless Admissions explicitly approves a dual-write rule.
- Use the **Website Application API** only (`X-ISSM-Application-Key`).
- Offering/programme resolution must be configured (`offering_id` / `offering_code` / mapped `programme_code`). `location2` values `Malaysia` / `Alagappa` are **not** automatically ISSM programme codes.
- Default: fail closed with `UNKNOWN_PROGRAMME` when university is set but unmapped (`allow_unmapped_university` = false).

## Bridge capabilities (completed independently)

- Map Application form fields → Application API payload
- Name / phone / email normalization
- Source attribution (`form_id=Application.php`, `enquiry_type=formal_application`, landing page)
- Optional consent passthrough when host posts `consent` / `consent_given`
- Server-side API key via config outside web root (`ISSM_APP_BRIDGE_CONFIG`)
- Unique `external_submission_id` / `request_id` + `Idempotency-Key` header
- Bounded JSONL outbox + `issm_application_bridge_process_outbox()` for retries
- Injectable HTTP transport for local tests
- No CRM business logic duplication (calls existing public Application API)

## Files

| File | Role |
| --- | --- |
| `issm-application-bridge.php` | Forwarder + outbox |
| `config.example.php` | Non-secret template (copy outside web root) |
| `include-after-local-save.snippet.php` | Host wiring sketch for `applicationprocess.php` |
| `README.md` | This document |

## Local verification (no remote writes)

- Vitest: `tests/unit/php-issm-application-bridge.contract.test.ts`
- JS harness mirroring PHP behaviour: `tests/helpers/php-application-bridge-harness.mjs`
- Scenarios: valid submit, required fields, unknown programme, duplicate (409), bad API key (401), temp 503 + retry, institution isolation, no email/WhatsApp flags
- **No** live POSTs to QA or Production in this package’s default tests
- PHP CLI may be absent on agent hosts; contract tests do not require `php` binary

## Install prerequisites (staging — not done in this PR)

1. Authorized read of `applicationprocess.php` (rotated credentials).
2. Confirm local insert + whether payment continues after submit.
3. QA Application API key + institution UUID + open offering map for Malaysia/Alagappa.
4. Hosting admin includes bridge **after** durable local save; cron for outbox.
5. **Never** install on live issm.in without controlled staging sign-off.

## Not installed / not pushed by default

This package is **not** deployed to issm.in by the ISSM-os PR. Production Supabase `ulfpefapjpglqrqbmgxp` is forbidden. QA writes are not performed by these local tests.
