# ISSM Admissions — Quick UAT Checklist

One-page operational checklist for the college UAT meeting.  
Statuses: tick when verified. Log failures in Issue Register.

**Build:** Final UAT Hardening on main · **Data:** synthetic preferred · **No credentials on this sheet**

---

## Environment Ready

- [ ] Pre-prod/UAT reachable
- [ ] Synthetic data present
- [ ] Issue register open
- [ ] Test CSV ready

## Accounts Ready

- [ ] Admin
- [ ] Manager
- [ ] Counsellor
- [ ] Reviewer
- [ ] Panel

## Admin Login

- [ ] Login PASS
- [ ] Session/role PASS
- [ ] Sign out PASS

## Manager Login

- [ ] Login PASS
- [ ] Command Center PASS

## Counsellor Login

- [ ] Login PASS
- [ ] Desk scoped correctly

## Reviewer Login

- [ ] Login PASS
- [ ] Nav = Dashboard / Applications / Documents / Eligibility

## Panel Login

- [ ] Login PASS
- [ ] Nav = Dashboard / Assigned Interviews / Applications

## Dashboard

- [ ] KPIs render
- [ ] Funnel renders
- [ ] Queues render
- [ ] No persistent loadError

## Lead CRM

- [ ] Lead Command Desk
- [ ] Search/filter
- [ ] Lead Workspace

## Follow-up

- [ ] Create
- [ ] Complete / reschedule

## Calls

- [ ] Log call + outcome

## Application

- [ ] List + stage/next action
- [ ] Journey stepper
- [ ] History

## Documents

- [ ] Queue / checklist
- [ ] Verify / reject (authorized)

## Eligibility

- [ ] Decision path

## Assessment

- [ ] Required / Not required as configured
- [ ] Or N/A

## Interview

- [ ] Schedule / list
- [ ] Or N/A

## Selection

- [ ] Record decision (Admin/Manager)
- [ ] Counsellor/Reviewer/Panel blocked

## Offer

- [ ] Draft → Issue → Accept path
- [ ] Email deferred acknowledged

## Confirmation

- [ ] Confirm + admission number

## Handover

- [ ] Hand over to Academics / completed synthetic proof
- [ ] No duplicate student system narrative

## Reports

- [ ] Funnel / Counsellor / Source / Applications / Offers / Confirmed (as role allows)
- [ ] Export CSV or XLSX

## Security

- [ ] Cross-role denials spot-checked
- [ ] Anonymous denied
- [ ] Institution isolation OK

## Responsive

- [ ] 1366×768 spot check
- [ ] 1440×900 spot check
- [ ] No critical overflow

## Issues Recorded

- [ ] All FAIL logged
- [ ] Classified (Bug/Config/Training/…)

## College Remarks Captured

- [ ] Written on sign-off draft

## Sign-off Decision

- [ ] ACCEPTED
- [ ] ACCEPTED WITH CONDITIONS
- [ ] REJECTED — RETEST REQUIRED

**Recorder:** _____________ **Date:** _____________
