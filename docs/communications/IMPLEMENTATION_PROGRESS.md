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

## Current checkpoint

CP-02 complete. Next: CP-03 Email Campaigns and Email Automation.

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
- `docs/communications/IMPLEMENTATION_PROGRESS.md`
- Targeted unit tests

## Database changes

Additive snapshot tables only (not applied to Production or QA):

- `admission_communication_recipient_snapshots`
- `admission_communication_recipient_snapshot_rows`

Page listing and explicit selection work without the migration. Select-all matching requires the snapshot tables.

## Actual validation results

- CP-01 targeted Vitest: 11 files, 99 tests passed
- CP-02 targeted Vitest: 2 files, 9 tests passed
- ESLint on CP-02 files: clean after removing synchronous effect state updates
- Full `tsc --noEmit`: Communications sources typecheck. Remaining errors are only in untracked `tests/unit/admissions.whatsapp-embedded-signup-coexistence.test.ts`

## Last checkpoint commit

CP-01: `ccfc6ffcd37c7137ff9d19310bc7c87911d0a722`

CP-02: pending commit on `feature/admissions-communications-center`.

## Exact next task

CP-03: consolidate Email Campaigns send/schedule/history and Email Automation rules without activating disabled Production rules.

## Blockers

- C: free space is ~7.5 GB. Target 20–25 GB is blocked by Cursor `state.vscdb` (~14.39 GB), which is protected workspace/chat history.
- Local `main` could not be fast-forwarded because it is checked out in `D:/ISSM ADMISSION/ISSM-os-add-staff-fix`. Feature branch was created directly from `origin/main`.
- Untracked Embedded Signup implementation is preserved. Full typecheck currently fails on the untracked coexistence test until that file is made compatible with current inbound extractors.
- Snapshot select-all needs QA apply of `20261225120000` before large selections can persist. Production apply remains forbidden.
