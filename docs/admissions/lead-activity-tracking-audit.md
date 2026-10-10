# Lead Activity Tracking — Phase 0 Audit + Gap Implementation

**Branch:** `feature/admissions-lead-activity-tracking` (from `origin/main` @ funnel-bar merge)  
**Date:** 2026-10-10  
**Awarding University:** PR #173 merged — independent of this work.

---

## CURRENT STATE SCORECARD (pre-fix)

| Area | Rating |
|------|--------|
| CURRENT LEAD TRACKING | **PARTIAL** |
| ASSIGNMENT | **PARTIAL** (engine/bulk/reassign write `admission_lead_assignment_events`; manual `assignLead` / self-claim did not) |
| NEWLY ASSIGNED | **DERIVABLE** (was status=`NEW` only; not assignment-clock based) |
| CALL TRACKING | **EXISTING** (`admission_lead_calls` + Log Call modal) |
| CALL OUTCOMES | **EXISTING** (ATTEMPTED / CONNECTED / NO_ANSWER / BUSY / CALLBACK_REQUESTED) |
| CALL DURATION | **MANUAL** (optional seconds; no telephony provider) |
| FOLLOW-UP | **EXISTING** (OPEN/COMPLETED/CANCELLED + reschedule CRM events) |
| TASKS | **EXISTING** (`admission_crm_tasks` + work queue) |
| EMAIL | **MIXED** (CRM jobs/provider path + mailto click logged as follow-up INITIATED) |
| WHATSAPP | **MIXED** (wa.me click + deferred/provider automation path) |
| NOTES | **PARTIAL** (OTHER follow-up with `Note:` prefix; incorrectly bumped CONTACTED) |
| TIMELINE | **PARTIAL** (merged assignment/followup/call/task/intake; missing channel/status CRM types) |
| STATUS HISTORY | **PARTIAL** (audit log only; not on CRM timeline) |
| ASSIGNMENT HISTORY | **PARTIAL** (table exists; gaps in writers) |
| FIRST-CONTACT SLA | **PARTIAL** (setting exists; clock = intake/created, not assignment) |
| TEAM LEADER MONITORING | **PARTIAL** (TEAM scope work queue + reports; no dedicated TL counsellor table) |
| COUNSELLOR WORKSPACE | **PARTIAL** (My Work + Lead Desk; no dedicated priority queue product) |
| REPORTS | **PARTIAL** (calls summary, MIS, funnel; not full SLA/response suite) |

### Misleading UI (pre-fix)

- Quick actions labeled **Email** / **WhatsApp** opened mailto / wa.me while logging INITIATED follow-ups that could bump lead to **CONTACTED**.
- Call modal defaulted outcome to **CONNECTED**.
- Dialer open could be confused with a completed call (no PHONE_ACTION_OPENED).

### Security / RLS

- Interaction tables (`calls`, `followups`, `tasks`, `crm_events`, `assignment_events`) already RLS + FORCE RLS + institution scoped in prior migrations.
- Counsellor vs TL ownership still primarily `canManageLeadOps` + assigned_to filters (RBAC V2 not in scope).

### Performance

- Work queue first-contact list limited to 50; assignment clock batch-fetched (no N+1 timeline).
- Indexes already on assignment events by lead; added calls `(lead_id, outcome, called_at)`.

---

## What was implemented (gaps only)

1. **`assignLead`** writes `admission_lead_assignment_events` + CRM `LEAD_ASSIGNED` / `LEAD_REASSIGNED`.
2. **Channel opens** → `logLeadChannelOpened` CRM events only (PHONE / EMAIL / WHATSAPP); **no** status bump, **no** SENT claim.
3. **Notes / INITIATED** no longer count as contact for status transitions; notes emit `NOTE_ADDED`.
4. **CONNECTED** call → NEW→CONTACTED + `STATUS_CHANGED` CRM event; NO_ANSWER does not.
5. **CALLBACK_REQUESTED** requires follow-up due and auto-creates scheduled follow-up.
6. **First-contact SLA** uses latest assignment clock + operational labels (NEWLY_ASSIGNED / WITHIN_SLA / SLA_DUE_SOON / SLA_BREACHED / CONTACTED).
7. **UI labels** Open Email / Open WhatsApp / Log Call Outcome; dialer open logged separately.
8. **Timeline** surfaces channel/status/assignment CRM event types.
9. Migration expands CRM event type check; **DB not applied** in this pass.

### Explicitly deferred (report-only / existing enough)

- Full TL counsellor performance table + Admissions Head drill-down product UI
- Dedicated loss-reason taxonomy
- Telephony / provider-verified calls
- Denormalized `last_activity_at` projection columns
- RBAC V2 team hierarchy
- Bulk fake call/follow-up prevention (already not offered)
- Full report suite redesign

---

## Recommended first-contact policy (locked in code)

Successful first contact = **CONNECTED** call (or meaningful follow-up that bumps status).  
Channel open / note / NO_ANSWER = attempt only.  
Reassignment **restarts** assignment-response SLA clock; call history preserved.
