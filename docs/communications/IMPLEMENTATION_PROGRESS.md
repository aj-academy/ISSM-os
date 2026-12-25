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

Untracked WhatsApp Embedded Signup files are present and preserved. They are **not** wired in yet: `getServerEnv()` on `origin/main` does not declare `ADMISSIONS_WHATSAPP_EMBEDDED_SIGNUP_QA_ONLY`.

No shared CRM campaign recipient selector exists yet. Bulk email/WhatsApp to selected CRM contacts is CP-02/CP-03/CP-04.

## Components reused

- Email Center panels, filters, history, reports, export route
- WhatsApp inbox workspace and inbox services
- Automation rules, templates, channels, operations, journeys, ops, diagnostics workspaces
- Existing permission gate `canManageLeadOps` / `requireAdmissionsLeadOpsManager`
- Existing communication queue, templates, channels, consents, jobs

## Current checkpoint

CP-01 complete. Next: CP-02 shared CRM contact selector.

## Completed work

- STEP 1 resource check and safe cleanup
- STEP 2 work protection and feature branch from latest `origin/main`
- CP-01 source inspection
- Four Communications routes with internal tabs
- Sidebar parent **Communications** with exactly four children
- Legacy Email Center / WhatsApp / Automation redirects
- Lead-level Cloud API inbox links updated
- Channel-scoped rule listing

## Changed files

- `src/app/(protected)/admissions/communications/**`
- Legacy admissions email/whatsapp/automation pages now redirect
- Navigation, chrome, Email Center, inbox, automation workspaces
- `docs/communications/IMPLEMENTATION_PROGRESS.md`
- Targeted unit tests

## Database changes

None in CP-01.

## Actual validation results

- Targeted Vitest: 11 files, 99 tests passed
- Full `tsc --noEmit`: CP-01 sources typecheck. Remaining errors are only in untracked `tests/unit/admissions.whatsapp-embedded-signup-coexistence.test.ts` (`coexistenceFields` missing on inbound extractor)

## Last checkpoint commit

Pending CP-01 commit on `feature/admissions-communications-center`.

## Exact next task

CP-02: implement one shared CRM recipient selector for Email Campaigns and WhatsApp Campaigns.

## Blockers

- C: free space is ~8.3 GB. Target 20–25 GB is blocked by Cursor `state.vscdb` (~14.39 GB), which is protected workspace/chat history.
- Local `main` could not be fast-forwarded because it is checked out in `D:/ISSM ADMISSION/ISSM-os-add-staff-fix`. Feature branch was created directly from `origin/main`.
- Untracked Embedded Signup implementation is preserved. Full typecheck currently fails on the untracked coexistence test until that file is made compatible with current inbound extractors.
