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

Replays return the original application without creating duplicates.

## Sample payload

Preferred offering identification (`offering_id`):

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

Human-readable programme mapping (only when exactly one OPEN offering exists for that programme):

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

Notes:

- `offering_code` is **not supported** (offerings have no `code` column). Requests that send only `offering_code` return `OFFERING_CODE_UNSUPPORTED`.
- If `programme_code` matches multiple OPEN offerings, the API returns `AMBIGUOUS_PROGRAMME_OFFERING` (no arbitrary pick).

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
