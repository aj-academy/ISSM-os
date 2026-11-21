# ISSM Collegedunia → Lead Intake API

**Contract status: PROPOSED** — not confirmed by Collegedunia. Field names and responses may change after partner sign-off.

Secure public endpoint for Collegedunia (or their middleware) to submit enquiries into Admissions CRM.

**Contract version:** `2026-11-20.proposed.v1`  
**QA status (Phase 5C-2):** Exercised successfully against QA institution `6131c818-b55b-4ca1-9c48-0d885c32bc8d`. Connection left **disabled** after testing.

## Endpoint

`POST /api/public/admissions/partners/collegedunia/{institutionId}`

Institution scope is the **path parameter**. The API key must belong to that institution’s enabled `COLLEGEDUNIA` integration. Body fields cannot override institution, assignee, vendor, or source.

## Authentication

- `X-ISSM-Lead-Key: <api_key>`
- or `Authorization: Bearer <api_key>`

Never send Supabase service-role credentials from Collegedunia.

Generate the key in Admissions → Integrations → Collegedunia. Key generation **does not** enable the connection; leave disabled until QA approval.

### Auth behaviour (QA-tested)

| Condition | HTTP | `reason` |
| --- | --- | --- |
| Integration disabled / missing | 404 | `NOT_FOUND` |
| Wrong or missing API key | 401 | `UNAUTHORIZED` |
| Key for another institution | 404 or 401 | `NOT_FOUND` / `UNAUTHORIZED` |

## External lead identity (required)

Use **one** of these body fields (preferred order):

1. `external_lead_id`
2. `request_id`
3. `idempotency_key`

Optional header: `Idempotency-Key` (used only when body external id is absent).

ISSM stores `collegedunia:{external_lead_id}`.

### Why incoming `lead_id` is stripped

`lead_id` is a **privileged** key (along with `institution_id`, `source`, assignee fields, API keys, etc.). It is removed before normalize so callers cannot override ISSM CRM lead ids or tenant scope. Partners must send `external_lead_id` (or `request_id` / `idempotency_key`), not `lead_id`.

## Required / validated fields

| Field | Rule |
| --- | --- |
| External lead id | Required (see above) |
| Mobile | Required; invalid → `INVALID_MOBILE` |
| Name | Prefer `full_name` or `first_name` / `last_name` |
| Consent | `consent_given: false` → 400 `CONSENT_REQUIRED`; missing → accepted as `unknown` |

## Idempotency / repeated external ID (QA-tested)

Replaying the **same** `external_lead_id` returns the **stored** outcome (typically `CREATED` with HTTP 201) and **does not** create a second CRM lead.

A **different** external id with the same mobile may return `DUPLICATE` or `AMBIGUOUS_DUPLICATE` (HTTP 200) per existing CRM duplicate rules.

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

| Field | Behaviour | Where it is visible |
| --- | --- | --- |
| Source | Always `COLLEGEDUNIA` (server-side). Client `source` is stripped. | CRM lead `source` |
| Medium | Dynamic from `utm_medium` / `medium` | Intake `receipt_ref.utm_medium` (not a dedicated lead column) |
| Campaign | Dynamic from `utm_campaign` / `campaign` | Lead `external_form_or_campaign` + `receipt_ref.utm_campaign` |
| City / state | Preserved when sent | Enquiry summary + `receipt_ref` |

Catalogue `primary_source_id` sync requires the service-role attribution grants migration (`20261120142000_…`); until applied, intake may log attribution skipped while still setting legacy `source`.

## Course / programme mapping

1. Look up `course` in Integration Hub programme mappings for this Collegedunia connection.
2. If mapped → attach the ISSM programme (`programme_id` set).
3. If unknown → **programme-neutral** lead (`programme_id` null) and keep `Course interest: …` in the enquiry summary (plus city/state).

Do not invent programme rows from partner traffic.

## Responses (QA-tested codes)

| HTTP | Meaning |
| --- | --- |
| 201 | Lead created (`result=CREATED`, may include `leadId`) — also used for idempotent replay of a prior CREATED |
| 200 | Duplicate / ambiguous duplicate acknowledged (`DUPLICATE` / `AMBIGUOUS_DUPLICATE`) |
| 202 | Durable receipt queued for retry (`result=RECEIVED`) |
| 400 | Invalid / consent denied / missing external id / mapping failure |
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

- Counsellor assignment: existing intake assignment engine (CREATED only). Unassigned is valid when institution assignment settings / programme rules yield no assignee.
- Duplicate person: durable duplicate result + duplicate inbox path
- Email / WhatsApp student acknowledgements: **not** enabled by this connector

## Staff visibility

- Source label: Collegedunia
- Campaign: lead `external_form_or_campaign` and intake history
- Medium / city / state / raw course: enquiry summary and intake receipt metadata
