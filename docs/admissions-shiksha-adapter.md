# Shiksha adapter (admissions)

## Live connection status

**MOCK / PENDING OFFICIAL API CONTRACT** — live connectivity is **BLOCKED**.

ISSM does **not** invent Shiksha endpoints, signing schemes, or live payload contracts.
`processShikshaWebhook` returns HTTP 501 (`LIVE_BLOCKED` / `BLOCKED_PENDING_OFFICIAL_API`)
until an official spec is documented and implemented.

Hub card status for configured Shiksha connections is **Test Mode** (never **Connected**).
Connection test explicitly refuses live verification.

Configuration UI can store connection records, secrets, field mappings, and programme
mappings. Live pull/push against Shiksha remains disabled.

See also [admissions-integration-hub.md](./admissions-integration-hub.md) for receipts and
acknowledgements.

## Test path (mock fixture)

Admins can process a **mock fixture** via `processShikshaMockFixture` (Integration Hub →
Shiksha → Test Lead). This path exercises field mapping, programme mapping, and the
canonical lead intake engine only — it does not call Shiksha.

### Mock fixture shape

| Field | Required | Notes |
| --- | --- | --- |
| `external_lead_id` | yes | Vendor lead id (also accepts `lead_id` / `enquiry_id`) |
| `candidate_name` | recommended | Full name; mapped to ISSM `full_name` by default |
| `mobile` | recommended | Phone / mobile |
| `email` | optional | Email address |
| `course_name` | optional | External programme / course label for programme mapping |
| `city` | optional | Stored on enquiry summary / metadata |
| `campaign` | optional | Form / campaign attribution |

Example:

```json
{
  "external_lead_id": "shiksha-test-001",
  "candidate_name": "Test Candidate",
  "mobile": "9999999999",
  "email": "test@example.com",
  "course_name": "MBA",
  "city": "Mumbai",
  "campaign": "mock-fixture"
}
```

When a webhook/API secret is configured on the connection, the mock processor verifies
the same key server-side for the admin test action.
