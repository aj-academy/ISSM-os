# ISSM Website → Lead Intake API

Secure public endpoint for institutional websites (WordPress/Forminator or other server-side callers) to submit enquiries into Admissions CRM.

**Contract version:** `2026-11-11.v1`

## Endpoint

`POST /api/public/admissions/leads/{institutionId}`

Institution scope is the **path parameter**. The API key must belong to that institution’s enabled `WEBSITE_API` integration. Body fields cannot override institution, assignee, vendor, or source.

## Authentication

- `X-ISSM-Lead-Key: <api_key>`
- or `Authorization: Bearer <api_key>`

Never send Supabase service-role credentials from the website.

## Idempotency

Prefer one of:

- header `Idempotency-Key`
- body `request_id` / `idempotency_key` / `external_submission_id`

Replays return the original durable outcome. Without a client id, ISSM derives a same-day content hash from mobile + email + programme + form.

## Sample payload

```json
{
  "request_id": "forminator-2313-entry-1001",
  "full_name": "Asha Rao",
  "mobile": "9876543210",
  "email": "asha@example.com",
  "programme_code": "MBA",
  "message": "Interested in the next intake",
  "form_id": "2313",
  "landing_page": "https://issm.in/",
  "referrer": "https://www.google.com/",
  "utm_source": "google",
  "utm_medium": "cpc",
  "utm_campaign": "mba-2026",
  "gclid": "Cj0KCQ…",
  "consent_given": true,
  "consent_timestamp": "2026-11-11T07:30:00.000Z",
  "submitted_at": "2026-11-11T07:30:00.000Z"
}
```

Forminator field aliases (`name-1`, `email-1`, `phone-1`/`phone-2`, `select-1`, `textarea-1`) are accepted by default mappings.

## Consent

- `consent_given: false` → HTTP 400 `CONSENT_REQUIRED` (no lead).
- Missing consent → accepted with `consent_state=unknown` on the intake receipt (backward compatible).
- Granted consent is recorded on `receipt_ref` (non-PII metadata).

## Attribution

Optional fields stored on the intake receipt (`receipt_ref`) when supplied:

`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, `landing_page`, `referrer`, `form_id`, `page_id`, `enquiry_type`, `department`, `campus`.

Campaign IDs are never fabricated. Full Google/Meta Ads analytics remain separate workstreams.

## Responses

| HTTP | Meaning |
| --- | --- |
| 201 | Lead created (`result=CREATED`, may include `leadId`) |
| 200 | Duplicate / ambiguous duplicate acknowledged without disclosing existing CRM ids |
| 202 | Durable receipt queued for retry (`result=RECEIVED`) |
| 400 | Invalid / consent denied / mapping failure |
| 401 | Unauthorized API key |
| 404 | No enabled Website API integration for institution |
| 413 | Payload too large |
| 429 | Rate limited |
| 503 | Receipt not durable — caller must retry |

Successful machine acknowledgements also include privacy-safe `receipt_id` / `ack_status` / `message` fields.

## CRM behaviour

- Source attribution: provider default `WEBSITE`
- Counselor assignment: existing intake assignment engine
- Duplicate person: durable duplicate result + duplicate inbox path
- Staff email / student acknowledgement / WhatsApp: **gated** — require approved automation rules + provider activation (see communication boundary). Not enabled by this contract alone.

## WordPress connector

Install-ready Forminator adapter:

`integrations/wordpress-issm-forminator-connector/`
