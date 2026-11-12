# ISSM PHP Application Bridge (Application.php → Application API)

Bridge version: **1.1.1** (source-verified against downloaded `applicationprocess.php`)

Original website PHP is **outside Git**:
`D:\ISSM ADMISSION\ISSM-website-source-readonly\php`

See `SOURCE-VERIFICATION.md` for writer/reader inventory.

## Verified application path

1. Public form: `Application.php` → `POST /applicationprocess.php` (`#selectionForm`)
2. AJAX pre-check: `POST /check_duplicate.php` (reads `Registered_Student_List`)
3. Writer: `applicationprocess.php` → **`INSERT applied_students`** then Camspay redirect
4. ISSM target: `POST /api/public/admissions/applications/{institutionId}` with `X-ISSM-Application-Key`
5. Idempotency: use local `$applicationRefNo` (`ISSMAPPREG…`) as `external_submission_id`

**Do not** send this flow to the Website Leads API.

## Staging hook

`staging/applicationprocess.issm-hook.snippet.php` — paste after local INSERT, before Camspay HTML.
Preserve payment + mail; never fail closed on ISSM outage (outbox retries).

## Programme mapping

`location2` = `Malaysia` | `Alagappa` only. Codes for ISSM offerings require **Admissions confirmation** (`config.example.php` left empty → `UNKNOWN_PROGRAMME`).

## Contact / brochure (not this bridge)

| Flow | Writer | ISSM |
| --- | --- | --- |
| Brochure | Forminator **2255** | Lead API via WordPress connector |
| Home enquiry | Forminator **2313** | Lead API via WordPress connector |
| `getintouchlatest` rows | **Writer missing** from download set | Blocked until writer source obtained |

## Local tests

`npm test -- tests/unit/php-issm-application-bridge.contract.test.ts`

No remote submits. PHP CLI optional (JS harness mirrors behaviour).

## Not installed

Not deployed to issm.in by this PR. Production Supabase forbidden.
