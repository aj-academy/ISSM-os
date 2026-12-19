# ISSM Shiksha → Lead Intake API

**Contract status: PROPOSED** — not fully confirmed by Shiksha. Field names and responses may change after partner sign-off.

Secure public endpoint for Shiksha (or their middleware) to submit enquiries into Admissions CRM.

**Contract version:** `2026-11-30.proposed.v1`  
**Architecture:** Mirrors Collegedunia partner intake (shared duplicate detection, attribution, programme mapping, Integration Hub).

## Endpoint

`POST /api/public/admissions/partners/shiksha/{institutionId}`

Intended Production URL (after deploy; remains disabled until enablement approval):

`https://one.issm.in/api/public/admissions/partners/shiksha/fc4973e1-e90b-4fb4-87f0-790646b0f7e0`

Institution scope is the **path parameter**. The API key must belong to that institution’s enabled `SHIKSHA` integration. Body fields cannot override institution, assignee, vendor, or source.

## Authentication

- `X-ISSM-Lead-Key: <api_key>`
- or `Authorization: Bearer <api_key>`

Generate a **dedicated** Shiksha key in Admissions → Integrations → Shiksha.  
**Never** reuse Collegedunia, Website, or NoPaperForms secrets.

Key generation **does not** enable the connection; leave disabled until QA approval.

| Condition | HTTP | `reason` |
| --- | --- | --- |
| Integration disabled / missing | 404 | `NOT_FOUND` |
| Wrong or missing API key | 401 | `UNAUTHORIZED` |

## External lead identity (required)

Preferred order (PROPOSED — confirm with Shiksha):

1. `external_lead_id`
2. `enquiry_id`
3. `request_id`
4. `idempotency_key`
5. `lead_id` / `leadId` (treated as **partner** id only; never overrides ISSM CRM lead ids)

Optional header: `Idempotency-Key` (used only when body external id is absent).

ISSM stores `shiksha:{external_lead_id}`. Retries must reuse the same id — do not mint a new id for the same enquiry.

## Field mapping (owner reference / PROPOSED)

| Shiksha / payload | ISSM |
| --- | --- |
| `name` | full name |
| `email` | email |
| `mobile` | mobile |
| `State` / `state` | state (enquiry + receipt) |
| `City` / `city` | city (enquiry + receipt) |
| `Faculty` / `faculty` | enquiry metadata |
| `Specialisation` / `specialisation` | enquiry metadata |
| `course` / `course_name` / `programme` | programme mapping input |
| `utm_medium` / `medium` | medium |
| `utm_campaign` / `campaign` | campaign |
| `source` | **ignored** — forced `SHIKSHA` |

Consent: `consent_given: false` → 400 `CONSENT_REQUIRED`; missing → accepted as `unknown` (**confirm with Shiksha**).

Timestamps: `submitted_at` / `received_at` / `created_at` accepted when present (**confirm preferred key**).

## Programme mapping

1. Look up course in Integration Hub programme mappings for this Shiksha connection.
2. If mapped → attach ISSM programme (`programme_id` set).
3. If unknown → **programme-neutral** lead; keep course / faculty / specialisation in enquiry text.

Do not invent programme rows. Initial live candidates: **MBA**, **PGPM** only (exclude test programmes).

## Responses

| HTTP | Meaning |
| --- | --- |
| 201 | Lead created (`CREATED`) — also idempotent replay of prior CREATED |
| 200 | Duplicate / ambiguous duplicate |
| 202 | Queued for retry (`RECEIVED`) |
| 400 | Invalid / consent denied / missing external id |
| 401 | Unauthorized |
| 404 | No enabled Shiksha integration |
| 413 / 429 / 503 | Too large / rate limited / retry |

Student email / WhatsApp acknowledgements are **not** enabled by this connector.

## Sample payload (fictional / PROPOSED)

```json
{
  "external_lead_id": "shiksha-demo-1001",
  "name": "Ravi Kumar",
  "mobile": "9876543210",
  "email": "ravi.kumar.demo@example.com",
  "City": "Chennai",
  "State": "Tamil Nadu",
  "Faculty": "Management",
  "Specialisation": "Marketing",
  "course": "MBA",
  "utm_medium": "affiliate",
  "utm_campaign": "mba-2026",
  "consent_given": true,
  "submitted_at": "2026-11-30T12:00:00.000Z"
}
```

## Partner confirmation still required

- Exact unique lead id field name
- Auth header name if different from `X-ISSM-Lead-Key`
- Consent + timestamp field names
- Exact course / Faculty / Specialisation strings for mapping
- Retry / error envelope expectations
