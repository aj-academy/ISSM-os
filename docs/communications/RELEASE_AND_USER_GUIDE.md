# Communications Center — Release and User Guide

## Four Communications routes

Sidebar parent: **Communications**. Exactly four children for Admissions Lead Ops:

| Option | Route |
|---|---|
| Email Campaigns | `/admissions/communications/email-campaigns` |
| Email Automation | `/admissions/communications/email-automation` |
| WhatsApp Campaigns | `/admissions/communications/whatsapp-campaigns` |
| WhatsApp Automation | `/admissions/communications/whatsapp-automation` |

`/admissions/communications` redirects to Email Campaigns.

Internal tabs:

- Email Campaigns: Overview, Compose, Recipients, History, Reports, Templates, Provider settings
- Email Automation: Overview, Rules, Templates, Execution history
- WhatsApp Campaigns: Inbox, Compose, Recipients, Templates, Delivery reports, Connection settings
- WhatsApp Automation: Journeys, Rules, Operations, Templates

Legacy URLs remain valid and redirect:

- `/admissions/email-center` → Email Campaigns
- `/admissions/whatsapp` → WhatsApp Campaigns inbox
- `/admissions/automation` and child automation URLs → the matching Communications tab

Lead Desk and Lead Profile keep contextual email, WhatsApp, consent, and communication history.

## Existing functionality reused

- Email Center overview, history, reports, and export
- WhatsApp Cloud API inbox, templates, journeys, ops, and diagnostics
- Automation rules, templates, channels, jobs, reminders, and workers
- `requireAdmissionsLeadOpsManager` / `canManageLeadOps`
- Lead read access, REAL/TEST scopes, email consent, WhatsApp consent
- Existing email provider and `/api/internal/admissions-communication-worker`

## New functionality implemented

- Shared CRM recipient selector with server-side search, filters, pagination, select page, and select-all snapshots
- Email campaign drafts, preview, staff-only test send, queue, schedule, pause, resume, and cancel
- WhatsApp campaign drafts and preview using Meta-approved templates
- WhatsApp campaign queue remains blocked while `live_enabled=false`
- On-demand campaign and recipient reports from stored job statuses
- Lazy-loaded composers and recipient selector
- Channel-scoped Email Automation overview
- Readable recipient exclusion reasons such as “Email consent required”
- Authorized staff capture of verified marketing email consent for selected contacts only
- Channel-scoped provider settings queries
- Full-width Communications page layout

## User operating instructions

1. Sign in as Admissions Admin, Admissions Manager, or a global / module administrator.
2. Open **Communications** and choose one of the four children.
3. Use **Recipients** or the Compose selector to filter CRM contacts. Do not export to Excel.
4. Review eligible, excluded, invalid, duplicate, opted-out, and consent-required counts before sending. If a selected contact shows **Email consent required**, record verified consent for those selected contacts only. Do not grant consent to the whole CRM.
5. **Send now** stays disabled until at least one selected contact is eligible. **Send test to me** uses the signed-in staff email and does not depend on CRM recipients.
6. Email campaigns send individually through the existing provider. Recipient lists are not placed in the message body.
7. WhatsApp campaigns use official Meta templates only. Queueing stays disabled until live sending is explicitly approved.
8. Open **View report** on a campaign to load recipient-level status. Reports load on demand.
9. Keep individual lead emails and chats on the lead record.

## Role permissions

| Role | Communications Center | Lead communication |
|---|---|---|
| Global Super Admin | Configuration and oversight | Authorized |
| Admissions Admin | Campaigns and automation | Authorized |
| Admissions Manager | Campaigns and automation where Lead Ops is granted | Team communication where permitted |
| Counsellor | Sidebar Communications hidden | Assigned-lead communication where permitted |

APIs and RLS enforce Lead Ops. Frontend hiding is not the only control.

## Provider configuration status

Previous Production inspection, not re-audited in this release:

- Email channel enabled
- Email channel-specific `secrets_configured=false`
- WhatsApp credentials configured
- WhatsApp `live_enabled=false`
- 34 active email templates
- 32 email automation rules; 2 enabled: `APPLICATION_SUBMITTED`, `STUDENT_HANDOVER_COMPLETED`
- 22 inactive WhatsApp templates
- 9 inactive WhatsApp automation rules

This release does not change those Production settings, credentials, or enabled rules.

## Database changes

Additive only. Not applied to QA or Production in this release:

- `20261225120000_admissions_communication_recipient_snapshots.sql`
- `20261225133000_admissions_email_campaigns.sql`
- `20261225143000_admissions_whatsapp_campaigns.sql`

These files are not on `scripts/production-migration-allowlist.txt`.

Existing tables reused: communication jobs, templates, channels, consents, WhatsApp conversations/messages/webhooks, email deliveries.

## Actual test results

- Targeted Communications Vitest: 6 files, 20 tests passed
- Email consent policy Vitest: 6 tests passed
- ESLint on the changed Communications files: 0 errors
- `tsc --noEmit`: passed after parking the preserved untracked coexistence test; that test still fails typecheck when present
- No REAL messages were sent
- WhatsApp live sending was not enabled
- Production migrations were not applied
- Authenticated browser walkthrough was not completed because the stored QA Admissions Admin login previously returned `invalid_credentials`

## Actual performance results

Measured on local `next start` against QA, unauthenticated:

| Request | Result |
|---|---|
| `GET /login` | 200 in 130 ms |
| `GET /admissions/login` | 200 in 70 ms |
| `GET /api/health` | 200 in 86 ms |
| `GET /admissions/communications/email-campaigns` | 307 in 16 ms |
| `GET /admissions/leads` | 307 in 19 ms |
| `GET /admissions/dashboard` | 307 in 21 ms |

Authenticated targets remain unmet as measurements:

- Initial Communications page load under 2 seconds: not measured after login
- Contact filtering under 1 second: not measured after login
- Campaign acknowledgement under 2 seconds: not measured; campaign tables are not applied on QA

Login itself does not fetch campaign data. Lead Desk and dashboard pages do not import campaign services.

## Known blockers

- C: free space remains below the 20–25 GB target because Cursor `state.vscdb` is protected history
- Local `main` is checked out in another worktree and was not fast-forwarded
- Untracked WhatsApp Embedded Signup files are preserved and not wired
- QA apply of the three additive migrations is required before snapshots and campaign queueing can persist
- Production apply remains forbidden until explicit approval
- WhatsApp campaign sending remains blocked while `live_enabled=false`
- Authenticated browser timings need a working QA Lead Ops login
- LEAD_CREATED student acknowledgement remains suppressed by the existing automation engine

## PR link and CI status

Branch: `feature/admissions-communications-targeted-fix`

PR: https://github.com/aj-academy/ISSM-os/pull/474

CI: `quality` passed on PR #474 in 6m59s (https://github.com/aj-academy/ISSM-os/actions/runs/51807841743). Vercel preview was skipped by Ignored Build Step. Do not merge or deploy without explicit approval.

## Deployment instructions

1. Review the PR. Do not merge without explicit approval.
2. Apply the three additive migrations to QA first.
3. Confirm Email Campaigns, Email Automation, WhatsApp Campaigns, and WhatsApp Automation.
4. Confirm legacy redirects.
5. Confirm WhatsApp `live_enabled` remains false.
6. Do not add the migrations to the Production allowlist until Production approval.
7. Keep the existing cron worker: `POST/GET /api/internal/admissions-communication-worker` with `CRON_SECRET`.

## Rollback instructions

1. Revert the Communications Center commits on the release branch.
2. Leave additive tables in place unless a later approved cleanup is required. Do not drop communication jobs, templates, or consent data.
3. Restore legacy sidebar entries only if the revert removes the Communications parent.
4. If QA tables were applied, they can remain unused. Dropping them is optional and must not touch existing communication rows.

## Live activation checklist

- [ ] QA migrations applied
- [ ] Authenticated Lead Ops walkthrough completed
- [ ] Email provider secrets confirmed
- [ ] TEST recipient campaign send completed
- [ ] Duplicate dispatch check completed
- [ ] Consent and REAL/TEST isolation confirmed
- [ ] WhatsApp Meta templates approved
- [ ] Explicit approval to set `live_enabled=true`
- [ ] Production migration approval
- [ ] Production allowlist update
- [ ] Merge and deploy approval

## Server migration dependencies

Compatible with future self-hosted Supabase/PostgreSQL:

- Campaign processing uses the existing Node worker route, not a Vercel-only queue
- Scheduler requirement: invoke `/api/internal/admissions-communication-worker` on a short interval with `CRON_SECRET`
- Domain events still use `/api/internal/admissions-domain-event-worker`
- WhatsApp webhook: `/api/webhooks/admissions/whatsapp/[institutionId]`
- Email provider webhooks: `/api/webhooks/resend` and `/api/webhooks/resend/inbound`
- No third-party WhatsApp gateway, wallet, or payment service was added
