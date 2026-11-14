# ISSM PHP Application Bridge (Application.php → Application API)

Bridge version: **1.1.2** (source-verified against application + Camspay callbacks)

Original website PHP is **NOT in the ISSM-os repository** (kept outside Git):
`D:\ISSM ADMISSION\ISSM-website-source-readonly\php` (19 files)

See `SOURCE-VERIFICATION.md` for writer/reader inventory.

## Verified application path

1. Public form: `Application.php` → `POST /applicationprocess.php` (`#selectionForm`)
2. AJAX pre-check: `POST /check_duplicate.php` (reads `Registered_Student_List`)
3. Pre-pay writer: `applicationprocess.php` → **`INSERT applied_students`** then Camspay redirect
4. Success: `camsuccess.php` (RC111) → upsert payment fields + `Registered_Student_List`
5. Failure: `camfailure.php` → status upsert (do not forward as paid)
6. ISSM target: `POST /api/public/admissions/applications/{institutionId}` with `X-ISSM-Application-Key`
7. Idempotency: `$applicationRefNo` / Camspay `trxnid` (`ISSMAPPREG…`)

**Do not** send this flow to the Website Leads API. **Do not** change fee amounts without authorization.

## Staging hooks

- `staging/applicationprocess.issm-hook.snippet.php` — primary (after local INSERT, before Camspay HTML)
- `staging/camsuccess.issm-hook.snippet.php` — optional idempotent enrich after RC111 DB upsert

## Programme mapping

`location2` = `Malaysia` | `Alagappa` only. Codes for ISSM offerings require **Admissions confirmation** (`config.example.php` left empty → `UNKNOWN_PROGRAMME`).

## Contact / brochure (not this bridge)

| Flow | Writer | ISSM |
| --- | --- | --- |
| Brochure | Forminator **2255** | Lead API via WordPress connector |
| Get In Touch / home enquiry | Forminator **2313** (confirmed via `getapplication___copy.php`) | Lead API via WordPress connector |
| Legacy `getintouchlatest` | Historical store still read by `getapplication.php` | Separate; no new PHP writer found |

## Local tests

`npm test -- tests/unit/php-issm-application-bridge.contract.test.ts`

No remote submits. PHP CLI optional (JS harness mirrors behaviour).

## Not installed

Not deployed to issm.in by this PR. Production Supabase forbidden.
