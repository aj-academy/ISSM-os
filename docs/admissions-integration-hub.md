# Admissions Integration Hub

Operational guide for the Integration Hub, vendor receipts, and vendor acknowledgements.

## Integration Hub

Route: `/admissions/integrations`

Provider detail: `/admissions/integrations/[provider]`

The hub lists advertising, productivity, developer, and lead-portal providers. Implemented
providers (Meta Lead Ads, Google Ads Lead Forms, Google Sheets, Website/API, Shiksha mock)
map to `admission_integrations` rows. Coming Soon entries cannot open a fake connection flow.

### Connection health

| Hub status | Meaning |
| --- | --- |
| Connected | Enabled + live-verified (or Website API key ready). Idle (no leads today) is still Healthy. |
| Needs Attention | Missing secrets while enabled, or recent failures after success. |
| Connection Error | Provider status `ERROR`. |
| Disabled | Connection turned off. |
| Not Connected / Available | No usable connection yet. |
| Test Mode | Mock-only providers (e.g. Shiksha) with configuration present — never shown as Connected. |
| Coming Soon | Catalog placeholder; no connect CTA. |

## Vendor receipt lifecycle

Every vendor/portal intake allocates an institution-scoped receipt:

`VR-YYYY-#######` (example: `VR-2026-0000001`)

Allocator: `admissions_next_vendor_receipt_code(institution_id)`

- Scoped by institution and calendar year
- Transaction-safe sequence table (`admission_vendor_receipt_counters`)
- Unique constraint on `(institution_id, receipt_code)`

Public outcome statuses exposed to vendors:

- `NEW_LEAD_CREATED`
- `MATCHED_EXISTING`
- `NEEDS_REVIEW`
- `REJECTED_INVALID`
- `RECEIVED` / `PROCESSING` (in-flight)

## Acknowledgement lifecycle

1. Intake finalizes → `maybeQueueVendorAckAfterIntake`
2. Row inserted into `admission_vendor_acknowledgements` as `QUEUED` (idempotent upsert)
3. Cron worker claims rows (`admissions_claim_vendor_acknowledgements` with `FOR UPDATE SKIP LOCKED`)
4. Status moves `QUEUED` → `PROCESSING` → `SENT` or retryable `QUEUED` / terminal `FAILED`

Individual emails are **off by default for batch members**. Batch intakes emit one summary
acknowledgement with counts derived from intake outcomes:

- Total Received
- New Leads
- Existing Matches
- Needs Review
- Rejected
- Failed

### Configure vendor acknowledgement

On a portal connection (Settings / acknowledgement config):

- `acknowledgement.enabled`
- `individualEmail` / `batchSummary`
- `toEmails` (or `recipient_email`)
- notify flags: new lead, matched, review, rejected

### Queue processing schedule

Canonical cron route (same `CRON_SECRET` as other admissions workers):

`POST /api/internal/admissions-intake-worker`

Runs:

1. `processPendingIntakeReceipts`
2. `processVendorAcknowledgementQueue`

Communication jobs continue on `/api/internal/admissions-communication-worker`.

### Failed acknowledgements

- Bounded retries via `attempt_count` / `max_attempts` and `next_attempt_at`
- Stale `PROCESSING` rows are reclaimed after ~10 minutes
- Manual retry: `retryVendorAcknowledgement` (requeues the same row; no duplicate job)
- Email failure never rolls back lead creation or receipt allocation

## Privacy rules

Vendor-facing payloads must not reveal:

- CRM lead id (unless an approved external contract requires it)
- Primary / latest / closing source
- Another vendor
- Counsellor
- Application / interview / offer / admission stage
- Internal notes or duplicate-candidate details

Safe matched wording:

> Submission processed successfully. The enquiry matched an existing institution record and your attribution has been recorded.

## Provider adapter contract

1. Normalize external payload → intake fields
2. Call `processAdmissionLeadIntake` (receipt-first)
3. Record source attribution via existing attribution path
4. Optionally queue vendor acknowledgement after intake
5. Never invent live API endpoints without an official provider specification

## Adding a future portal safely

1. Add catalog entry with `implemented: false` or `liveAvailable: false` until the contract exists
2. Add migration only for schema that is shared (vendors/receipts already exist)
3. Implement normalize + processor behind the official contract
4. Keep hub card honest (never Connected until live handshake succeeds)
5. Wire acknowledgement settings like Shiksha / Website API

## Shiksha

See [admissions-shiksha-adapter.md](./admissions-shiksha-adapter.md).

**Status: MOCK / PENDING OFFICIAL API CONTRACT.** Live webhook returns HTTP 501.
Do not document Shiksha as live-connected.
