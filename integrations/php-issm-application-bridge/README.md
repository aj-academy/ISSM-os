# ISSM PHP Application Bridge (Application.php → Application API)

Install-ready **sample** bridge for the public `Application.php` flow on issm.in.

## Verified public facts (2026-11-11)

| Item | Evidence |
| --- | --- |
| Public form | `https://issm.in/Application.php` — custom PHP, **not** Forminator |
| Submit action | `POST /applicationprocess.php` (`form#selectionForm`) |
| Duplicate check | AJAX `POST /check_duplicate.php` with `email` + `mobile` |
| Fields | `firstname`, `admlstname`, `Admemail`, `admMblNumber`, `gender`, `degree`, `col_Univ`, `Admaddress`, `location` (exam centre city), `location2` (Malaysia / Alagappa) |
| Processor path leak on empty GET | `/home/issm-adm/htdocs/issm.in/applicationprocess.php` (+ `PHPMailer.php`) |
| ISSM target API | `POST /api/public/admissions/applications/{institutionId}` |

## Critical product rule

This flow is a **formal application**, not a generic CRM enquiry lead.

- Do **not** POST Application.php submissions to `/api/public/admissions/leads/...` unless Admissions explicitly approves a dual-write rule.
- Use the **Website Application API** only.
- Offering/programme resolution must be configured (`offering_id` / `offering_code` / mapped `programme_code`). `location2` values `Malaysia` / `Alagappa` are **not** automatically ISSM programme codes.

## Relationship to admin lists

| Admin list (login-walled) | Likely related submit path | Verified? |
| --- | --- | --- |
| `registeredapplicantlist.php` | `Application.php` → `applicationprocess.php` | **NOT SOURCE-VERIFIED** (high confidence from UX/copy only) |
| `getintouch_copy.php` | Unknown custom enquiry writer; sibling public list `getintouch.php` titled “Enqiury Data” | **UNKNOWN** without PHP source |
| `broucher_entry_list.php` | Unknown brochure writer; Forminator `2255` is brochure **page** but not proven to fill this PHP list | **UNKNOWN** without PHP source |

## Install prerequisites

1. Separately authorized read-only access to `applicationprocess.php` source (rotated credentials; do not reuse prior SFTP secrets).
2. Confirm where the processor inserts rows and whether payment continues after submit.
3. QA Website API key + institution UUID + open offering mapping for Malaysia/Alagappa preferences.
4. Hosting admin to include the bridge **after** local durable save (so ISSM outage does not lose the application).

## Suggested integration pattern

1. Keep existing `applicationprocess.php` local persistence + mail behaviour.
2. After a successful local save, call `issm_application_bridge_forward($post, $externalId)`.
3. On transient ISSM failure, enqueue a bounded local retry file/table (implement with host patterns; sample includes a simple JSONL outbox).
4. Never expose the API key in browser JS.

## Files

- `issm-application-bridge.php` — config + forwarder + bounded JSONL outbox
- `config.example.php` — copy to a path **outside** the web root when possible

## Not installed

This package is **not** deployed to issm.in by the ISSM-os PR.
