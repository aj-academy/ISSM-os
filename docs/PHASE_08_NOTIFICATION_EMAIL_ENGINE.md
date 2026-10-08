# Phase 8 — Central Notification & Email Engine

ACAD-12. One reusable communication engine. Phase 8 implements the engine plus Timetable integration only.

WhatsApp is not implemented (DEC-09 unresolved). Attendance, assessments, marks, documents, and announcements are not implemented.

The application is the source of truth. Email is only a delivery channel.

## Notification data model

New migration: `supabase/migrations/20260912240000_notification_email_engine.sql`

Phase 2–7 migrations were not modified.

### `notification_events`

One canonical business communication event.

- `event_key`, `source_entity_type`, `source_entity_id`
- `title`, `body_text`, `cta_path`, `importance` (`NORMAL` | `IMPORTANT`)
- `email_requested`, `recipient_count`, `metadata`, `status`
- Status: `RECORDED` → `FANNED_OUT` (or `PARTIAL` / `FAILED`)

Normal students and faculty do not query this table. Super Admin may select institution events for delivery monitoring.

### `notifications`

Per-user in-app inbox. Unique `(event_id, user_id)`.

Users may `SELECT` own rows and `UPDATE` only `read_at`. A trigger blocks changes to event, user, title, body, CTA, and importance. No browser `INSERT` or `DELETE`.

`acknowledged_at` is not added. Future acknowledgement can be a later nullable column; Phase 8 does not invent unused acknowledgement workflow.

### `email_deliveries`

Per-user transactional email queue and delivery log.

Unique `idempotency_key` (`event_id:user_id:email:template_key`) and unique `(event_id, user_id, template_key)`.

Stores `to_email` because send requires it. Does not copy phone, marks, documents, or full student profiles.

No extra `notification_event_recipients` table. Inbox rows plus delivery rows are the recipient snapshot.

## Event model

Approved keys exist on the table check constraint. Phase 8 active Timetable keys:

- `TIMETABLE_CREATED` — first publish of a draft
- `TIMETABLE_UPDATED` — published edit, or archive of a published class (worded as a schedule change, not “ARCHIVED”)
- `TIMETABLE_CANCELLED`
- `TIMETABLE_RESCHEDULED`

Later keys are reserved only: assessment, marks, document, announcement, attendance warning.

Draft create/edit does not notify students or faculty.

## Recipient resolution

Central interface: `resolveNotificationRecipients` in `src/server/services/notifications/recipient-resolver.ts`.

Production Timetable resolution is **not** performed in the browser and does **not** accept `recipientUserIds`.

`record_notification_event_fanout` resolves ACTIVE faculty on the assignment plus ACTIVE students whose ACTIVE enrolment matches programme / batch / semester / section. Results are deduplicated by `user_id`.

Preview uses `count_timetable_notification_recipients`, which returns a **count only**. Unauthorized callers receive `0`.

### Audience-changing published updates

If `faculty_assignment_id` changes on a published entry, fan-out receives **old ∪ new** assignment IDs.

Students who lost the class still receive `TIMETABLE_UPDATED` so they are not left believing the old schedule exists.

Both assignments must be in the caller’s institution. Coordinators must have scope on both before the write. Super Admin is institution-scoped, not cross-tenant.

### Cancellation / reschedule

Uses the occurrence’s current assignment only. Not the whole institution.

## Recipient snapshot

Historical targeting is the set of `notifications` and `email_deliveries` rows created at event time.

A later section move does not rewrite those rows.

Queued `to_email` is the address at event time. The worker does not retarget a different person if the profile email later changes.

If the user is `INACTIVE` or `SUSPENDED` at send time, the delivery becomes `SKIPPED`. It is never marked `DELIVERED`.

## Deduplication

- In-app: unique `(event_id, user_id)`
- Email: unique idempotency key
- SQL `DISTINCT ON (user_id)` during fan-out

## Transaction model

Phase 8A closed the residual crash window.

Communication-required timetable actions run as **one PostgreSQL transaction** via:

- `publish_timetable_with_notifications`
- `update_published_timetable_with_notifications`
- `archive_published_timetable_with_notifications`
- `cancel_timetable_occurrence_with_notifications`
- `reschedule_timetable_occurrence_with_notifications`

Inside that transaction:

1. Authorize from `auth.uid()` (active Super Admin or in-scope Coordinator)
2. Validate institution from `current_app_user_institution_id()` (no client institution argument)
3. Check `expectedVersion`
4. Core slot-conflict check
5. Write timetable / exception
6. Write required audit
7. Resolve recipients internally (never `recipient_user_ids`)
8. Create `notification_events` + `notifications`
9. Create `email_deliveries` only if `email.events` is enabled
10. Record `notification_operations` idempotency key
11. COMMIT

Only after commit may the email worker call Resend.

If notification, mandatory audit, or email-queue insert fails, the timetable write rolls back.

If Resend fails later, timetable + inbox remain. Delivery becomes `FAILED` and may be retried.

Draft create/edit/archive does not enter these RPCs.

Migration: `supabase/migrations/20260912250000_atomic_timetable_notifications.sql`

## Email queue and DEC-08

`app_settings` key `email.events` defaults every Timetable email flag to `false`.

DEC-08 is unresolved. Development default is **email disabled** so credentials added later cannot accidentally bulk-mail.

In-app notification cannot be turned off from this policy UI.

Super Admin `/academics/admin/email` can toggle the four Timetable email flags. Provider API keys are not shown.

## Email templates

Code templates with stable keys:

- `timetable.created.v1`
- `timetable.updated.v1`
- `timetable.cancelled.v1`
- `timetable.rescheduled.v1`

Faculty cannot write raw HTML. Templates include institution name, event title, subject, section, date/time, room, and an Open Timetable CTA.

They do not include student lists, marks, documents, phones, internal IDs, or auth details.

In-app bodies are plain text.

## Email providers

`EmailProvider` in `src/server/services/email/provider.ts`.

Factory: `createEmailProvider()` in `src/server/services/email/create-email-provider.ts` selects by `EMAIL_PROVIDER`:

| Value | Provider |
|---|---|
| missing / `resend` | `ResendProvider` |
| `smtp` | `SmtpProvider` (nodemailer) |
| anything else | fail-closed configuration error |

`ResendProvider` uses `fetch` to `https://api.resend.com/emails` with `Authorization` and `Idempotency-Key`. Timetable code never imports Resend directly.

If the selected provider’s credentials or `EMAIL_FROM` are missing, the provider fails closed. No developer from-address is invented.

SMTP/Gmail: when the SMTP server accepts the message the delivery is marked provider-accepted / SENT. SMTP does not provide Resend-style delivery webhooks; do not mark DELIVERED without a real delivery signal.

The official Resend SDK is not installed. Database uniqueness is authoritative. The HTTP `Idempotency-Key` header is sent when a Resend send is attempted.

## Worker

`POST /api/internal/email-worker` (GET allowed for cron).

Protected by `CRON_SECRET` as `Authorization: Bearer …`. Secret must be at least 16 characters. Missing secret fails closed (401). Not under `NEXT_PUBLIC_*`.

`proxy.ts` does not authorize `/api/*`. The route checks the secret itself.

Claim: `claim_email_deliveries` uses `FOR UPDATE SKIP LOCKED`. Batch default 25, max 50 (`EMAIL_WORKER_BATCH_SIZE`).

`EXECUTE` is revoked from `authenticated` and granted to `service_role` only.

Without Supabase or a configured outbound email provider (`EMAIL_PROVIDER=resend` + Resend keys, or `EMAIL_PROVIDER=smtp` + SMTP keys), the application still builds. The worker returns a configuration error and does not send.

## Retry / idempotency

Retryable: 429, 5xx, network. Backoff: 1m, 5m, 30m, 2h. Max attempts default 5.

Permanent: 400/401/403/404/422, invalid recipient, hard bounce. Not retried indefinitely.

Retry updates the same row. It does not insert a new delivery.

Manual Super Admin retry: `FAILED` only. Not `PROVIDER_ACCEPTED`, `DELIVERED`, `BOUNCED`, `SKIPPED`, or `PROCESSING`.

## Delivery states

| Status | Meaning |
|---|---|
| `QUEUED` | Waiting locally. No provider request. |
| `PROCESSING` | Claimed by a worker. |
| `PROVIDER_ACCEPTED` | Provider accepted the API request. **Not** inbox delivery. |
| `DELIVERED` | Provider webhook confirmed delivery. |
| `FAILED` | Local or provider failure. May be retryable. |
| `BOUNCED` | Provider reported a hard bounce. Do not auto-retry. |
| `SKIPPED` | Account inactive/suspended at send time. |

Hard bounce does not disable the student account.

## Webhook

`POST /api/webhooks/resend`

- Fail closed without `RESEND_WEBHOOK_SECRET`
- Verify Svix-style HMAC (`svix-id`, `svix-timestamp`, `svix-signature`)
- Reject timestamps older than 5 minutes
- Reject unverified POSTs (no trust-all path)
- Map `email_id` → `provider_message_id`
- `email.delivered` → `DELIVERED`
- permanent `email.bounced` → `BOUNCED`
- Idempotent via `provider_event_id`
- No role/session; no sensitive response body

Live signature verification against a real Resend signing secret is pending credentials.

## Unread / read

`read_at = now()` on the caller’s own row only. No audit for normal reads.

Unread badge uses `count` / `head: true`, not a full inbox load.

## Timetable integration

| Action | Notify? | Event |
|---|---|---|
| Draft create/edit | No | — |
| Publish draft | Yes | `TIMETABLE_CREATED` |
| Published edit | Yes | `TIMETABLE_UPDATED` (old ∪ new assignment) |
| Archive draft | No | — |
| Archive published | Yes | `TIMETABLE_UPDATED` (“removed from your timetable”) |
| Cancel occurrence | Yes | `TIMETABLE_CANCELLED` |
| Reschedule occurrence | Yes | `TIMETABLE_RESCHEDULED` |

CTA: `/academics/student/timetable?week=` and `/academics/faculty/timetable?week=` when a civil date is known.

## Super Admin delivery monitor

`/academics/admin/delivery`

Shows event key, recipient count, queued, accepted, delivered, failed, bounced. Failed rows can be retried.

Does not dump student inbox bodies into the admin page.

Coordinator institution-wide delivery visibility is **deferred**. Scope cannot safely fall back to the whole institution.

## Authorization / RLS

| Table | Student / Faculty | Coordinator | Super Admin | Writes |
|---|---|---|---|---|
| `notification_events` | No | No | Institution SELECT | Fan-out DEFINER only |
| `notifications` | Own SELECT + own `read_at` | Own only | Own inbox only | Fan-out DEFINER |
| `email_deliveries` | No | No | Institution SELECT | Worker / webhook / retry via service role |

## SECURITY DEFINER review

All new helpers pin `search_path = public`.

| Function | DEFINER | EXECUTE | Notes |
|---|---|---|---|
| `notification_assignment_recipients` | Yes | Revoked from `authenticated` | Returns user_id + email + kind. Institution-filtered. Internal only. |
| `notification_caller_can_manage_assignments` | Yes | `authenticated` | Boolean only. Super Admin or in-scope Coordinator. Missing or cross-institution IDs fail. |
| `count_timetable_notification_recipients` | Yes | `authenticated` | Count only. Unauthorized → 0. |
| `record_notification_event_fanout` | Yes | `authenticated` | Self-authorizes manager. Resolves recipients internally. Does not send email. |
| `claim_email_deliveries` | Yes | `service_role` only | `SKIP LOCKED`. Batch ≤ 50. |
| `notifications_protect_immutable_columns` | Trigger | n/a | Blocks content/user/event mutation. |
| `timetable_write_required_audit` | Yes | Revoked | Internal mandatory audit insert. |
| `timetable_assert_manager_for_assignments` | Yes | Revoked | Raises if caller is not SA / in-scope Coordinator. |
| `timetable_core_publish_conflict` | Yes | Revoked | Core slot overlap. Institution from `auth.uid()`. |
| `publish_timetable_with_notifications` | Yes | `authenticated` | Self-authorizes. No recipient IDs. No institution argument. |
| `update_published_timetable_with_notifications` | Yes | `authenticated` | Old ∪ new assignment IDs. |
| `archive_published_timetable_with_notifications` | Yes | `authenticated` | Schedule-change copy, not “ARCHIVED”. |
| `cancel_timetable_occurrence_with_notifications` | Yes | `authenticated` | Occurrence audience only. |
| `reschedule_timetable_occurrence_with_notifications` | Yes | `authenticated` | Occurrence audience only. |

`timetable_class_labels` and other Phase 7 helpers were not changed.

Phase 8A residual crash window: **CLOSED** for communication-required timetable actions.

## Phase 7 recipient-function hardening

**Decision: OPTION A.**

`timetable_recipient_user_ids` remains in the Phase 7 migration but Phase 8 **revokes `EXECUTE` from `public`, `anon`, and `authenticated`**.

Students and faculty cannot call it to enumerate class membership.

The application no longer calls that RPC. Preview is count-only. Fan-out resolves recipients internally.

## Tests

Unit coverage for NOT-01–15, EMAIL-01–10, TT-NOT-01–06, SEC-NOT-01–09 is implemented as domain logic plus migration/source contracts.

Live DB/RLS and live Resend suites exist and stay skipped until credentials exist.

Playwright covers unauthenticated notification routes, no public delivery page, and no student-facing WhatsApp/attendance links on login.

## Idempotency (Phase 8A)

`notification_operations.operation_key` is unique, e.g. `TIMETABLE_PUBLISH:{entryId}:{expectedVersion}`.

A retried request with the same key returns the stored result and does not write a second timetable change, event, inbox row, or email.

Inbox and email uniqueness from Phase 8 remain in place.

## Live status

- LIVE SUPABASE / RLS: **SKIPPED — SUPABASE NOT CONFIGURED**
- LIVE RESEND DELIVERY: **SKIPPED — RESEND NOT CONFIGURED**

Do not send test messages to real students.

## Client decisions still required

- DEC-08 exact email-enabled academic events
- DEC-09 WhatsApp later / V1
- Institution email sender / domain (`EMAIL_FROM`)
- Institution timezone (still `institutions.timezone`, often unset)
- Combined timetable-write + fan-out RPC if the residual crash window must be closed
