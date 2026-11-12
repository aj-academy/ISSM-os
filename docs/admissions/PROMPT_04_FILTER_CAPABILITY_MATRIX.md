# Prompt 04 — Filter Capability Matrix

Inventory of existing Admissions filter capabilities. Prompt 04 standardizes presentation only; it does not invent unsupported filters.

| Module | Search | Status / type | Employee | Programme / AU | Source | Date field(s) | URL params | Live UI wave |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Lead Desk | name, mobile, lead ID | lead status, journey, follow-up due, queues | assignedToUserId (authorized staff list) | programmeId | primary + closing source, campaign | created / last activity / next follow-up | yes | **Live** |
| Admissions Reports | report category search | report-specific (e.g. assignedState on LEAD) | counsellorUserId when `canViewTeamReports` | programmeId, awardingUniversityId | free-text source | reporting datePreset (+ CUSTOM) | yes | **Live** |
| Offers | offer / applicant / application | offer status, expiringSoon | — | awardingUniversityId | — | — | yes | **Live** (reuse validation) |
| Applications | applicant search | round / pipeline status | counsellor where supported | university / programme | — | module-specific | yes | Deferred |
| Interviews | existing | interview status | counsellor where supported | university | — | module-specific | yes | Deferred |
| Calls / Activities | existing | outcome / type | multi counsellor where supported | — | — | activity date presets | yes | Deferred |
| My Work / CRM queues | existing | bucket / scope | counsellorId (team) | university | — | — | yes | Deferred |
| Duplicate Inbox | — | duplicate status | — | — | — | — | yes | Deferred |
| Command Center | — | dashboard dimensions | — | programme / source drill-downs | source | dashboard datePreset | yes | Deferred |
| Team Management | search | status | — | — | — | — | yes | Deferred |

## Notes

- Employee options are always parent-supplied (institution-scoped). Filters never broaden RLS.
- Date presets resolve via institution timezone helpers (`Asia/Kolkata` when configured).
- Draft vs applied: panel edits do not mutate results until Apply.
- Cancel / Escape discards draft; Reset restores module defaults.
