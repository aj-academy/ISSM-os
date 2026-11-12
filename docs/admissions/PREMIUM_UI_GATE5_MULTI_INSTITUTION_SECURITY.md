# Gate 5 — Cross-institution security test design

**Status:** Design only. No second QA institution, membership, or user created.  
**QA project:** `wfjfqrhrvfxhtehipnwv`  
**Known institution:** ISSM `6131c818-b55b-4ca1-9c48-0d885c32bc8d`  
**Evidence:** Active/archived leads and applications all share that single `institution_id`. Manager JWT / admin inspection finds no second usable institution for Admissions fixtures.

## Fixture requirement (blocked without approval)

To run true negative cross-institution tests, separately approve one of:

1. **Minimal:** create Institution B + one ACTIVE Admissions membership (COUNSELLOR or ADMISSIONS_MANAGER) + 1 lead + 1 CRM task + 1 follow-up + 1 application (synthetic markers `GATE5_XINST_`).
2. **Reuse:** if a dormant second institution already exists in QA with zero Admissions data, seed only memberships/records — still requires explicit approval.

Until then: multi-institution RLS execution is **BLOCKED**; single-institution employee-scope tests remain available.

## Positive access (Institution A / existing QA)

| Area | Actor | Expect |
|------|-------|--------|
| Lead Desk | Manager / Admin | See institution A active leads |
| Lead Profile / contacts | Manager | Open lead by id within A |
| CRM tasks / My Work | Assignee | See own OPEN/COMPLETED buckets |
| Follow-ups | Manager | See follow-ups for A leads after fixtures |
| Applications | Manager | See SUBMITTED apps for A |
| Reports / Command Center | Manager | Institution-scoped KPIs for A |
| Source Intelligence | Manager | Sources for A leads |
| Employee selection | Lead-ops roles | Eligible A staff only |

## Negative access (require Institution B or forged IDs)

Prove via **authorized app context + backend**, not nav hiding:

| Area | Attack | Expect |
|------|--------|--------|
| Lead visibility | Direct `/admissions/leads/{foreignId}` | 404/FORBIDDEN; no PII |
| CRM task | List/count with foreign `institution_id` or forge task id | Empty / FORBIDDEN |
| Follow-up | Read/update foreign follow-up | FORBIDDEN |
| Application | Open foreign application | FORBIDDEN |
| Contact info | API returning phone/email for foreign lead | Denied |
| Reports | Request report with foreign institution claim | Scoped to session institution |
| Institution switching | Attempt switch to B without membership | Refused |
| Assignment | Assign A lead to B user / assign B lead | FORBIDDEN |
| Source Intelligence | Mutate foreign source attribution | FORBIDDEN |
| Employee selection | Pick B staff as assignee | Not listed / rejected |

## RLS / auth mechanisms to assert

- Session `institution_id` from membership, not client-supplied.
- Table policies on `admission_leads`, `admission_crm_tasks`, `admission_lead_followups`, `admission_applications`.
- `requireAdmissionsUser` + `canManageLeadOps` for TEAM scope.
- No service-role in browser paths.

## Employee-scope substitute (executable today after Officer fix + My Work fixtures)

1. Officer (COUNSELLOR) MY scope: sees only `GATE5_MYWORK_OFFICER_TODAY`.
2. Officer TEAM scope: FORBIDDEN without lead-ops.
3. Manager MY: does not include Officer-assigned task.
4. Manager TEAM: includes Officer task.
5. Direct task id belonging to other employee: update denied for Counsellor.

## ADDITIONAL_APPROVAL_REQUIRED

YES — create Institution B fixtures (or confirm dormant institution + seed). Do not create privileged users beyond one COUNSELLOR/Manager on B.
