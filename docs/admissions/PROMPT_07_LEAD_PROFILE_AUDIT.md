# Prompt 07 — Lead Profile audit

Base: PR #308 (`feature/admissions-premium-lead-desk` @ `97356de7`).
Branch: `feature/admissions-premium-lead-profile`.

## Classification

| Area | Decision | Notes |
| --- | --- | --- |
| Lead CRM workspace shell | REDESIGN | Premium header, contact toolbar, mobile order, sticky bar |
| Source Intelligence | REDESIGN | First → Latest → Closing journey strip; history retained |
| Closing source edit | KEEP | Existing `setLeadClosingSourceAction` |
| Primary source edit | KEEP | Existing modal + `changeLeadPrimarySourceAction` |
| Activity timeline | KEEP | Merged events, filters, Load more (page 30) |
| Follow-ups / calls / tasks | KEEP | Existing modals and server actions |
| Assignment | KEEP | `LeadAssignDialog` + audit events |
| Call open vs completed | COMBINE | `tel:` Call + separate Log Call outcome |
| WhatsApp external | KEEP | `wa.me` labelled Open WhatsApp |
| WhatsApp in-app composer | COMBINE | Gated shell; Send unavailable until provider |
| Email | KEEP | In-app composer when permitted; else mailto |
| Admission journey | NEW (read-only) | Contextual preview; no R1 rule changes |
| Duplicate / archive / matching | KEEP | Untouched |
| RLS / migrations | DEFER | None in this wave |
| WhatsApp Business API | DEFER | Later communication wave |
| Full student journey UX | DEFER | Later wave |

## KEEP contracts

- Institution-scoped server authorization
- Channel initiation logging ≠ delivery / completed call
- First / Latest / Closing source independence
- Timeline deterministic merge + paging
