# ISSM Website → Application Intake API

Secure public endpoint for the external ISSM website to submit applications.

## Endpoint

`POST /api/public/admissions/applications/{institutionId}`

## Authentication

Use the institution Website API key (same integration secret as lead API):

- `X-ISSM-Application-Key: <api_key>`
- or `X-ISSM-Lead-Key: <api_key>`
- or `Authorization: Bearer <api_key>`

Never send Supabase service-role credentials from the website.

## Idempotency

Send either:

- header `Idempotency-Key: <opaque-key>`
- or body `external_submission_id` / `request_id`

Replays return the original application without creating duplicates. A replay of a
submission that previously failed mapping is re-processed and updates the same receipt.

## Identifying the offering

Exactly one OPEN offering must be resolved. Resolution order:

1. `offering_id` (UUID of an OPEN offering)
2. `offering_code` — exact, normalized (trimmed, case-insensitive) match on
   `admission_program_offerings.code`
3. `offering_code` — active `OFFERING` row in `admission_external_code_maps`
   (integration-specific rows win over institution-wide rows)
4. `programme_code` — active `PROGRAMME` row in `admission_external_code_maps`, else
   `programmes.code`; then **exactly one** OPEN offering for that programme
5. Otherwise the request fails (see below). Nothing is picked arbitrarily.

`offering_code` and `programme_code` can be renamed per integration with the Field mapping
editor (Admissions → Integrations → Website API). `offering_id` is always read from the
payload as-is.

## Application.php field aliases

The public issm.in form `Application.php` posts to `/applicationprocess.php` with:

`firstname`, `admlstname`, `Admemail`, `admMblNumber`, `gender`, `degree`, `col_Univ`, `Admaddress`, `location`, `location2`

Default mappings accept the identity aliases (`firstname` / `admlstname` / `Admemail` / `admMblNumber`).  
`location2` values (`Malaysia`, `Alagappa`) are **not** auto-mapped to programme/offering codes — configure Hub maps or the PHP application bridge config.

This flow must use the **Application** API. Do not treat it as a generic Website Lead unless product explicitly approves dual-write rules.

Install-ready sample bridge: `integrations/php-issm-application-bridge/` (not installed on the live site).

## Sample payloads

Preferred (`offering_id`):

```json
{
  "external_submission_id": "web-2026-000123",
  "first_name": "Asha",
  "last_name": "Rao",
  "email": "asha.rao@example.com",
  "mobile": "9876543210",
  "date_of_birth": "2004-05-12",
  "offering_id": "uuid-of-open-offering"
}
```

Stable business code (`offering_code`):

```json
{
  "external_submission_id": "web-2026-000125",
  "name": "Asha Rao",
  "mobile": "9876543210",
  "email": "asha.rao@example.com",
  "offering_code": "PGDM-2026-JUL"
}
```

Programme mapping (only when exactly one OPEN offering exists for that programme):

```json
{
  "external_submission_id": "web-2026-000124",
  "first_name": "Asha",
  "last_name": "Rao",
  "mobile": "9876543210",
  "email": "asha.rao@example.com",
  "programme_code": "TEST_PA"
}
```

## Failure responses and the intake inbox

Failed requests are **persisted as intake receipts** so staff can review and retry them at
`/admissions/applications/intake-inbox`.

| HTTP | `result`         | Typical `reason`                                                                 |
| ---- | ---------------- | -------------------------------------------------------------------------------- |
| 400  | `INVALID`        | `MISSING_IDENTITY`, `MISSING_OFFERING`, `INVALID_OFFERING_ID`, `MISSING_EMAIL`   |
| 409  | `AMBIGUOUS`      | `AMBIGUOUS_PROGRAMME_OFFERING`, `AMBIGUOUS_OFFERING_MAP`, `AMBIGUOUS_OFFERING_CODE` |
| 422  | `FAILED_MAPPING` | `UNKNOWN_OR_CLOSED_OFFERING`, `UNKNOWN_OFFERING_CODE`, `UNKNOWN_PROGRAMME`, `NO_OPEN_OFFERING`, `OFFERING_NOT_OPEN` |

An admin selects an OPEN offering in the inbox and retries; the same receipt is updated and
marked resolved when the application is created.

## Success response

```json
{
  "ok": true,
  "result": "SUBMITTED",
  "applicationId": "...",
  "applicationNumber": "ISSM-ADM-2026-000010",
  "applicantId": "..."
}
```

## Notes

- Application Channel is stored as `WEBSITE` (not acquisition source).
- Canonical applicant/application tables are reused.
- Downstream journey remains Documents → Eligibility → MET → Interview → …
