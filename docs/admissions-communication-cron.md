# Admissions communication cron setup

Admissions reminders and outbound messages only progress when something calls
the two internal workers on a schedule.

**Vercel Hobby** only allows cron expressions that run at most once per day, so
this repo does **not** put `*/5` schedules in `vercel.json` (that rejects the
deployment). Use the GitHub Actions workflow below (or any external HTTPS cron)
for the 5-minute cadence. On **Vercel Pro+**, you may optionally add Vercel Cron
to `vercel.json` instead.

Until a scheduler is configured and verified for an environment, treat
reminders and queued communications as **not live** there.

## Workers

| Worker | Route | Cadence | What a call does |
| --- | --- | --- | --- |
| Domain-event worker | `/api/internal/admissions-domain-event-worker` | every **5 min** | Advances lead-import chunks, marks stale imports, **plans reminders** (`planReminders`), **fires due reminders** (`fireDueReminders`), claims domain events and enqueues communication jobs. |
| Communication worker | `/api/internal/admissions-communication-worker` | every **1–5 min** | Delivers queued communication jobs (email/WhatsApp) with retries. |
| Intake worker | `/api/internal/admissions-intake-worker` | every **5 min** when secrets exist | Retries Meta/vendor intake receipts only (no outbound email). |
| Vendor acknowledgement worker (gated) | `/api/internal/admissions-vendor-ack-worker` | every **5 min** when enabled | Sends queued vendor acknowledgement emails + batch finalize. |
| Academics email worker (gated) | `/api/internal/email-worker` | every **5 min** when enabled | Delivers `email_deliveries` (timetable policy emails). |

Domain-event, communication, and intake workers are always invoked when secrets exist.
Vendor acknowledgement and academics email workers require repository variable
`ENABLE_INTAKE_AND_EMAIL_WORKERS=true` (GitHub Actions → Variables). Leave this
**unset** until QA verifies `ADMISSIONS_APP_URL` targets an isolated environment.

Partner sync also performs one **awaited** reclaim on the request path when a
receipt ends in a retryable temporary failure, so recovery does not depend on
GitHub Actions cadence or non-durable `after()` callbacks.

All routes accept `POST` (and `GET`, so Vercel Cron works) and require
`Authorization: Bearer $CRON_SECRET`. The secret must be at least 16
characters; a missing, short or wrong secret returns `401`. Never put it in the
URL or in a `NEXT_PUBLIC_*` variable.

A reminder is emailed in two hops, so **both** workers must run: the
domain-event worker turns a due reminder into a `REMINDER_DUE` event and
enqueues a job; the communication worker sends it. Reminder timing precision is
therefore bounded by the domain-event worker cadence (5 min) plus the
communication worker cadence.

## GitHub Actions (recommended on Vercel Hobby)

Workflow: `.github/workflows/admissions-workers.yml` (`*/5 * * * *` + manual
`workflow_dispatch`).

Repository secrets:

| Secret | Value |
| --- | --- |
| `ADMISSIONS_APP_URL` | Target app origin for the **intended** environment (QA first; Production only after signed off). No trailing slash required. |
| `CRON_SECRET` | Same as the app env `CRON_SECRET` (≥ 16 chars) for that environment |

If either secret is missing, the workflow skips the HTTP calls (so forks stay green).
Do **not** set `ENABLE_INTAKE_AND_EMAIL_WORKERS=true` (academics email) until
`ADMISSIONS_APP_URL` is verified non-Production or Production activation is
explicitly approved. Intake worker invoke no longer depends on that variable.

## External scheduler (any host, cron-job.org, ...)

```bash
# every 5 minutes
curl -fsS -X POST "$APP_URL/api/internal/admissions-domain-event-worker" \
  -H "Authorization: Bearer $CRON_SECRET"

# every 1-5 minutes
curl -fsS -X POST "$APP_URL/api/internal/admissions-communication-worker" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Crontab equivalent:

```cron
*/5 * * * * curl -fsS -X POST https://<app>/api/internal/admissions-domain-event-worker -H "Authorization: Bearer $CRON_SECRET"
*/2 * * * * curl -fsS -X POST https://<app>/api/internal/admissions-communication-worker -H "Authorization: Bearer $CRON_SECRET"
```

## Vercel Cron (Pro plan or higher)

Set `CRON_SECRET` (≥ 16 chars) in the Vercel project env; Vercel Cron sends
`Authorization: Bearer $CRON_SECRET` on its `GET` invocations. Example
`vercel.json` fragment (do **not** commit this on Hobby — deploy will fail):

```json
{
  "crons": [
    { "path": "/api/internal/admissions-domain-event-worker", "schedule": "*/5 * * * *" },
    { "path": "/api/internal/admissions-communication-worker", "schedule": "*/5 * * * *" }
  ]
}
```

Notes:

- Sub-daily schedules require Vercel Pro (or higher). Hobby is once/day only.
- Cron runs only on the production deployment, not previews.
- Prefer one scheduler (Actions **or** Vercel Cron), not both, to avoid double work.

## Default reminder rules

Under **Admissions → Automation → Templates**, `Install defaults` installs the
default templates and (idempotently) four enabled `REMINDER_DUE` rules emailing
the applicant:

| Reminder kind | Lead time | Template |
| --- | --- | --- |
| `ASSESSMENT` (MET) | 1440 min (24 h) before | `MET_REMINDER` |
| `ASSESSMENT` (MET) | 120 min (2 h) before | `MET_REMINDER` |
| `INTERVIEW` | 1440 min (24 h) before | `INTERVIEW_REMINDER` |
| `INTERVIEW` | 120 min (2 h) before | `INTERVIEW_REMINDER` |

**Offset sign:** `reminder_offset_minutes` is a *positive* number of minutes
**before** the anchor (`due_at = anchor_at - offset`). Negative values are
rejected. A rule with the same kind + offset is never duplicated, and staff
edits or deactivation of a rule are preserved.

**Anchors:**

- `INTERVIEW` — `admission_interviews.scheduled_at` for `SCHEDULED` interviews.
- `ASSESSMENT` — Phase 5 `admission_assessment_attempts.scheduled_at`
  (`SCHEDULED`) **and** MET `admission_met_attempts` in `SCHEDULED` status,
  anchored to `deadline_at` when set, otherwise the window end
  `available_until`. MET attempts with no `available_until` have no deadline
  and therefore get no reminder. Reminders are cancelled automatically when
  the attempt is started, submitted, cancelled, expired or its time changes.

If a reminder's computed time is already in the past when it is first planned
(e.g. a 24 h rule for a test 5 h away), it fires on the next worker pass.

## Verifying

1. Call each worker once with the secret; expect `200 {"ok":true,...}`. The
   domain-event worker summary reports `remindersPlanned`, `remindersFired`
   and `jobsCreated`.
2. Without or with a wrong secret, expect `401`.
3. Create a MET attempt with a window end or schedule an interview within the
   next day, call the domain-event worker, then the communication worker, and
   confirm a job is created and sent (Automation → Operations).
