# Communications Center — Implementation Progress

## Approved scope

Consolidate all existing Admissions email and WhatsApp functionality under one sidebar parent, **Communications**, with exactly four children:

1. Email Campaigns
2. Email Automation
3. WhatsApp Campaigns
4. WhatsApp Automation

Preserve lead-level communication actions and history. Do not affect Academics, Placements, authentication, or shared communication services. Keep WhatsApp `live_enabled=false`. Do not send to REAL contacts. Do not apply Production migrations.

## Existing functionality identified

Inspected on `feature/admissions-communications-center` based on `origin/main` `f32f4a02`.

| Surface | Current route | Notes |
|---|---|---|
| Email Center | `/admissions/email-center` | Overview, history, reports, CSV/XLSX export. Lead Ops only. |
| WhatsApp inbox | `/admissions/whatsapp` | Cloud API inbox. Lead Ops only. Counsellors use wa.me. |
| Automation overview | `/admissions/automation` | Rules, queue, provider snapshot. |
| Rules | `/admissions/automation/rules` | Email + WhatsApp rules in one list. |
| Templates | `/admissions/automation/templates` | Channel filter already exists in UI. |
| Channels | `/admissions/automation/channels` | Email + WhatsApp provider config. Secrets write-only. |
| Operations | `/admissions/automation/operations` | Job history and retries. Channel filter exists. |
| WhatsApp journeys | `/admissions/automation/whatsapp-journeys` | Default disabled. |
| WhatsApp ops | `/admissions/automation/whatsapp-ops` | Monitoring, kill switch. |
| Diagnostics | `/admissions/automation/diagnostics` | Email + WhatsApp internal QA sends. |
| Lead composers | Lead Desk / Lead Profile | Contextual email and WhatsApp actions. Keep in CRM. |

Untracked WhatsApp Embedded Signup files are present and preserved. They are **not** wired in yet.

No previous shared CRM campaign recipient selector existed. Lead Desk selection was page-local only.

## Components reused

- Email Center panels, filters, history, reports, export route
- WhatsApp inbox workspace and inbox services
- Automation rules, templates, channels, operations, journeys, ops, diagnostics workspaces
- Existing permission gate `canManageLeadOps` / `requireAdmissionsLeadOpsManager`
- Lead read access, REAL/TEST scopes, email and WhatsApp consent ledgers
- Existing communication queue, templates, channels, consents, jobs
- Lead Profile communication job history

## Current checkpoint

Targeted Communications fix in progress on `feature/admissions-communications-targeted-fix` from `origin/main` `758438dd`. Do not merge or deploy without explicit approval.

## Completed work

- STEP 1 resource check and safe cleanup
- STEP 2 work protection and feature branch from latest `origin/main`
- CP-01 source inspection
- Four Communications routes with internal tabs
- Sidebar parent **Communications** with exactly four children
- Legacy Email Center / WhatsApp / Automation redirects
- Lead-level Cloud API inbox links updated
- Channel-scoped rule listing
- CP-02 shared CRM recipient selector for Email and WhatsApp Campaigns
- CP-03 Email Campaign compose, queue, schedule, pause, resume, cancel, and staff-only test send
- Existing Email Automation rules, templates, and execution history reused
- Existing enabled Production rules left unchanged; no new rules activated
- CP-04 WhatsApp Campaign compose using Meta-approved templates, with live sending left off
- Existing WhatsApp inbox, journeys, ops, templates, and connection settings reused
- CP-05 page isolation, lazy campaign composers, channel-scoped Email Automation overview
- Bounded campaign enqueue with batched lead and consent revalidation
- On-demand campaign and recipient reports using stored job statuses only
- CP-06 targeted validation, production build, release guide, and unauthenticated route timings
- Targeted fix: readable recipient exclusion reasons, selected-contact email consent recording, channel-scoped settings queries, and full-width Communications pages

## Changed files

- `src/app/(protected)/admissions/communications/**`
- Legacy admissions email/whatsapp/automation pages now redirect
- Navigation, chrome, Email Center, inbox, automation workspaces
- `src/lib/admissions/communications/recipient-selector-policy.ts`
- `src/server/services/admissions/communications/recipient-selector.ts`
- `src/app/api/admissions/communications/recipients/route.ts`
- `src/components/admissions/communications/campaign-recipient-selector.tsx`
- `src/components/admissions/communications/campaign-recipient-selector-lazy.tsx`
- `supabase/migrations/20261225120000_admissions_communication_recipient_snapshots.sql`
- `src/lib/admissions/communications/email-campaign-policy.ts`
- `src/server/services/admissions/communications/email-campaigns.ts`
- `src/app/api/admissions/communications/email-campaigns/route.ts`
- `src/components/admissions/communications/email-campaign-compose.tsx`
- `src/components/admissions/communications/email-campaign-compose-lazy.tsx`
- `supabase/migrations/20261225133000_admissions_email_campaigns.sql`
- `src/lib/admissions/communications/whatsapp-campaign-policy.ts`
- `src/server/services/admissions/communications/whatsapp-campaigns.ts`
- `src/app/api/admissions/communications/whatsapp-campaigns/route.ts`
- `src/components/admissions/communications/whatsapp-campaign-compose.tsx`
- `src/components/admissions/communications/whatsapp-campaign-compose-lazy.tsx`
- `supabase/migrations/20261225143000_admissions_whatsapp_campaigns.sql`
- `src/lib/admissions/communications/campaign-report-policy.ts`
- `src/server/services/admissions/communications/campaign-reports.ts`
- `src/components/admissions/communications/campaign-report-panel.tsx`
- `src/server/services/admissions/communications/automation-overview.ts`
- `docs/communications/IMPLEMENTATION_PROGRESS.md`
- `docs/communications/RELEASE_AND_USER_GUIDE.md`
- Targeted unit tests

## Database changes

Additive tables only (not applied to Production or QA):

- `admission_communication_recipient_snapshots`
- `admission_communication_recipient_snapshot_rows`
- `admission_email_campaigns`
- `admission_whatsapp_campaigns`

Campaign queueing requires the campaign tables and recipient snapshots.

Existing indexes reused: unique `(institution_id, idempotency_key)` on jobs, lead/job indexes, Email Center indexes. WhatsApp campaign drain index added on the unapplied `20261225143000` migration.

## Actual validation results

- CP-01 targeted Vitest: 11 files, 99 tests passed
- CP-02 targeted Vitest: 2 files, 9 tests passed
- CP-03 targeted Vitest: 5 files, 30 tests passed
- CP-04 targeted Vitest: 2 files, 7 tests passed
- CP-05 targeted Vitest: 7 files, 26 tests passed
- CP-06 targeted Vitest: 17 files, 162 tests passed
- ESLint on `src` and `tests/unit`: 0 errors, 1 pre-existing warning in `met-runner.tsx`
- `tsc --noEmit`: passed with the preserved untracked coexistence test parked; that test still fails when present
- Production build: passed against QA Supabase
- Unauthenticated QA `next start` redirected Communications routes to login
- QA Admissions Admin login from the local PR-301 store returned invalid credentials
- Login, Admissions dashboard, and Lead Desk pages do not import campaign services
- Email Automation overview is scoped to EMAIL rules, templates, channels, and jobs
- PR #472 `quality` passed in 9m13s, then again in 7m28s on `7a52e033` (run 51791578845)

## Last checkpoint commit

CP-01: `ccfc6ffcd37c7137ff9d19310bc7c87911d0a722`

CP-02: `353a6ea00b4cfced62e9c84c18506308413849a5`

CP-03: `abbdf77c231aa8c55059a06d478e8f777abbc6d2`

CP-04: `7a1477c1f8d46579ee2110b8b7695382bf74ba49`

CP-05: `e486c0bcb4d1db9f30e0e4f870077fe3e7cde89e`

CP-06: `7a52e03321673f714cc1e038c93d3ce4437c23dd`

## Exact next task

Review https://github.com/aj-academy/ISSM-os/pull/474. Do not merge, deploy, apply Production migrations, or enable live WhatsApp.

## Blockers

- C: free space is ~6.87 GB. Target 20–25 GB is blocked by Cursor `state.vscdb` (~14.39 GB), which is protected workspace/chat history.
- Local `main` could not be fast-forwarded because it is checked out in `D:/ISSM ADMISSION/ISSM-os-add-staff-fix`. Feature branch was created directly from `origin/main`.
- Untracked Embedded Signup implementation is preserved. Full typecheck currently fails on the untracked coexistence test until that file is made compatible with current inbound extractors.
- Snapshot select-all needs QA apply of `20261225120000` before large selections can persist. Production apply remains forbidden.
- Email campaign queueing needs QA apply of `20261225133000`. Production apply remains forbidden.
- WhatsApp campaign queueing needs QA apply of `20261225143000` and remains blocked while `live_enabled=false`. Production apply remains forbidden.
- LEAD_CREATED student acknowledgement remains suppressed by the existing automation engine. Enquiry acknowledgement is configurable in Email Automation and is not auto-enabled.
- Authenticated page-load and contact-filter timings were not collected because QA Admissions Admin login returned invalid credentials.
- Unauthenticated login loaded in 130 ms. Authenticated Communications, contact-filter, and campaign-acknowledgement targets remain unmeasured.
