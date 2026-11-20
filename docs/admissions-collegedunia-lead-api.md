# ISSM Collegedunia → Lead Intake API

**Contract status: PROPOSED** — not confirmed by Collegedunia. Field names and responses may change after partner sign-off.

Secure public endpoint for Collegedunia (or their middleware) to submit enquiries into Admissions CRM.

**Contract version:** `2026-11-20.proposed.v1`

## Endpoint

`POST /api/public/admissions/partners/collegedunia/{institutionId}`

Institution scope is the **path parameter**. The API key must belong to that institution’s enabled `COLLEGEDUNIA` integration. Body fields cannot override institution, assignee, vendor, or source.

## Authentication

- `X-ISSM-Lead-Key: <api_key>`
- or `Authorization: Bearer <api_key>`

Never send Supabase service-role credentials from Collegedunia.

Generate the key in Admissions → Integrations → Collegedunia. Key generation **does not** enable the connection; leave disabled until QA approval.

## Idempotency

Prefer:

- header `Idempotency-Key`, or
- body `external_lead_id` / `request_id`

ISSM stores `collegedunia:{external_lead_id}`. Replays return the original durable outcome without creating a second lead.

## Sample payload (proposed)

```json
{
  "external_lead_id": "cd-987654321",
  "full_name": "Asha Rao",
  "mobile": "9876543210",
  "email": "asha@example.com",
  "course": "MBA",
  "city": "Hyderabad",
  "state": "Telangana",
  "utm_medium": "cpc",
  "utm_campaign": "mba-spring-2026",
  "consent_given": true,
  "submitted_at": "2026-11-20T08:00:00.000Z"
}
```

## Source, medium and campaign

| Field | Behaviour |
| --- | --- |
| Source | Always `COLLEGEDUNIA` (server-side). Client `source` is stripped. |
| Medium | Dynamic from `utm_medium` / `medium` → intake `receipt_ref` |
| Campaign | Dynamic from `utm_campaign` / `campaign` → `external_form_or_campaign` + `receipt_ref` |

## Course mapping

1. Look up `course` in Integration Hub programme mappings for this Collegedunia connection.
2. If mapped → attach the ISSM programme.
3. If unknown → create a **programme-neutral** lead (`programme_id` null) and keep `Course interest: …` in the enquiry summary (plus city/state).

Do not invent programme rows from partner traffic.

## Consent

- `consent_given: false` → HTTP 400 `CONSENT_REQUIRED` (no lead).
- Missing consent → accepted with `consent_state=unknown` on the receipt (backward compatible).

## Responses

| HTTP | Meaning |
| --- | --- |
| 201 | Lead created (`result=CREATED`, may include `leadId`) |
| 200 | Duplicate / ambiguous duplicate acknowledged without disclosing existing CRM ids |
| 202 | Durable receipt queued for retry (`result=RECEIVED`) |
| 400 | Invalid / consent denied / mapping failure |
| 401 | Unauthorized API key |
| 404 | No enabled Collegedunia integration for institution |
| 413 | Payload too large |
| 429 | Rate limited |
| 503 | Receipt not durable — caller must retry |

### Success example

```json
{
  "ok": true,
  "success": true,
  "result": "CREATED",
  "leadId": "11111111-1111-4111-8111-111111111111",
  "receipt_id": "…",
  "ack_status": "NEW_LEAD_CREATED",
  "message": "…",
  "contract_version": "2026-11-20.proposed.v1"
}
```

### Error example

```json
{
  "ok": false,
  "result": "INVALID",
  "reason": "INVALID_MOBILE",
  "contract_version": "2026-11-20.proposed.v1"
}
```

## CRM behaviour

- Counsellor assignment: existing intake assignment engine (CREATED only)
- Duplicate person: durable duplicate result + duplicate inbox path
- Email / WhatsApp student acknowledgements: **not** enabled by this connector

## Staff visibility

- Source label: Collegedunia
- Campaign: lead `external_form_or_campaign` and intake history
- Medium / city / state / raw course: enquiry summary and intake receipt metadata
