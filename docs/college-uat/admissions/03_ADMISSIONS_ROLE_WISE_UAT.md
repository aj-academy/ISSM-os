# ISSM Admissions — Role-Wise UAT

Use with `09_ADMISSIONS_UAT_TEST_CASES.csv`.  
Status values: `NOT TESTED` | `PASS` | `FAIL` | `BLOCKED` | `NOT APPLICABLE`.  
Severity: `P0` | `P1` | `P2` | `FUTURE FEATURE` (on FAIL / observation).

**Result columns for every test:** Test ID | Module | Role | Scenario | Precondition | Steps | Expected Result | Actual Result | Status | Severity | Screenshot / Evidence | Remarks | Tested By | Test Date

---

## A. Admissions Admin

| Test ID | Scenario | Precondition | Steps | Expected Result |
|---|---|---|---|---|
| UAT-ADM-001 | Login | Active Admin identity | `/admissions/login` → Sign in as Admissions Officer/Admin | Session → Command Center; role label correct |
| UAT-ADM-002 | Dashboard loads | Logged in | Open `/admissions/dashboard` | KPIs/funnel/queues render; no persistent loadError |
| UAT-ADM-003 | Navigation | Logged in | Walk Overview/CRM/Process/Operations/Management links | Routes open; no dead links in nav |
| UAT-ADM-004 | Lead visibility | Synthetic leads exist | `/admissions/leads` | Leads list/search/filter works |
| UAT-ADM-005 | Lead assignment | Eligible counsellors | Assign lead where UI supports | Assignment persists; assignee sees lead |
| UAT-ADM-006 | Applications | Apps exist | `/admissions/applications` | List shows stage/next action columns |
| UAT-ADM-007 | Documents | Queue data or empty | `/admissions/queues/documents` | Queue filters + empty/error states OK |
| UAT-ADM-008 | Eligibility | As above | `/admissions/queues/eligibility` | Queue usable |
| UAT-ADM-009 | Assessment | Config dependent | `/admissions/queues/assessments` | Queue or empty state; no crash |
| UAT-ADM-010 | Interviews | — | `/admissions/interviews` | List/filters work |
| UAT-ADM-011 | Selection decision | Eligible app | Application → Selection → Record decision | SELECTED/WAITLISTED/REJECTED/HOLD/PENDING saved |
| UAT-ADM-012 | Offer issue | Selected app | Create draft → Issue offer | Status ISSUED |
| UAT-ADM-013 | Confirmation | Accepted offer | Confirm admission | CONFIRMED + admission number |
| UAT-ADM-014 | Handover | Confirmed | Hand over to Academics | Handover COMPLETED or clear failure state |
| UAT-ADM-015 | Reports | — | `/admissions/reports` + export | Reports load; CSV/XLSX download |
| UAT-ADM-016 | Settings | Setup permission | `/admissions/settings` | Admissions Setup panels accessible |
| UAT-ADM-017 | Team / Admin hub | Team permission (module admin) | `/admissions/team`, `/admissions/admin` | Access per policy; unauthorized users denied |
| UAT-ADM-018 | Institution isolation | Multi-institution if available | Attempt cross-institution IDs | Denied / empty — no foreign data |
| UAT-ADM-019 | Unauthorized anonymous | Signed out | Open `/admissions/dashboard` | Redirect to login / denied |
| UAT-ADM-020 | Logout | Logged in | Sign out | Session cleared; protected routes denied |

---

## B. Admissions Manager

| Test ID | Scenario | Steps | Expected Result |
|---|---|---|---|
| UAT-MGR-001 | Login | Sign in as Admissions Manager | Manager Command Center |
| UAT-MGR-002 | Team pipeline | Dashboard + leads | Funnel/queues/team performance cards as implemented |
| UAT-MGR-003 | Lead visibility & assignment | Leads desk | Can view/assign within lead-ops policy |
| UAT-MGR-004 | Follow-ups | `/admissions/work` | Create/complete/reschedule follow-ups |
| UAT-MGR-005 | Applications & queues | Apps + document/eligibility queues | Process visibility |
| UAT-MGR-006 | Selection / Offer / Confirmation / Handover | Journey actions | Manager can execute selection-manager actions |
| UAT-MGR-007 | Reports (team scope) | Team-only reports (Application, Selection, Offer, …) | Accessible |
| UAT-MGR-008 | Role restriction — Team Access | Open `/admissions/team` if not module admin | Access denied unless elevated |
| UAT-MGR-009 | Imports / Integrations / Automation screens | Open Operations links | Pages load; live providers remain deferred |

---

## C. Counsellor

| Test ID | Scenario | Steps | Expected Result |
|---|---|---|---|
| UAT-COU-001 | Login | Counsellor identity | Counsellor dashboard |
| UAT-COU-002 | My leads / Command Desk | `/admissions/leads` | Desk loads; filters/search |
| UAT-COU-003 | Lead Workspace | Open lead | Overview + journey + actions |
| UAT-COU-004 | Follow-up lifecycle | Create → reschedule → complete | Status transitions Open→Completed |
| UAT-COU-005 | Call logging | Log call + outcome | Call recorded; visible in Calls |
| UAT-COU-006 | Next follow-up | Schedule next | Appears in Today/Upcoming |
| UAT-COU-007 | Qualification | Set Qualified | Status label Qualified |
| UAT-COU-008 | Application context | Open related application | Stage/next action visible |
| UAT-COU-009 | Document status visibility | View Documents tab | Read progress; verify may be restricted |
| UAT-COU-010 | Unauthorized Selection | Attempt Record decision | Forbidden / control hidden |
| UAT-COU-011 | Unauthorized Offer issue | Attempt Issue offer | Forbidden / control hidden |
| UAT-COU-012 | Unauthorized Admin | `/admissions/team` or Settings write | Denied |
| UAT-COU-013 | Reports self-scope | Counsellor Performance / Follow-up / Call | Own scope only |

---

## D. Application Reviewer

| Test ID | Scenario | Steps | Expected Result |
|---|---|---|---|
| UAT-REV-001 | Login | Application Reviewer | Reviewer dashboard (documents/eligibility KPIs) |
| UAT-REV-002 | Nav scope | Inspect sidebar | Dashboard, Applications, Documents Queue, Eligibility Queue |
| UAT-REV-003 | Documents pending | Documents queue | Filters Awaiting review / Rejected / Missing |
| UAT-REV-004 | Verify document | Verify action | Status Verified |
| UAT-REV-005 | Reject / resubmission | Reject | Rejected — resubmission required |
| UAT-REV-006 | Eligibility decision | Finalize Eligible / Not eligible / etc. | Decision persisted |
| UAT-REV-007 | Application context | Open application | Journey readable |
| UAT-REV-008 | No lead CRM desk in nav | Check sidebar | No Leads / Calls primary CRM ops (per reviewer profile) |
| UAT-REV-009 | Unauthorized offer issue | Offer tab | No Issue offer when `canManageOffers` false |
| UAT-REV-010 | Unauthorized confirmation | Confirm admission | Forbidden / hidden |
| UAT-REV-011 | Unauthorized lead reassignment | Attempt lead ops URLs | Denied / not available |

---

## E. Panel Member

| Test ID | Scenario | Steps | Expected Result |
|---|---|---|---|
| UAT-PAN-001 | Login | Panel Member | Panel Command Center |
| UAT-PAN-002 | Assigned interviews | `/admissions/interviews?filter=assigned` | Only assigned (or empty state) |
| UAT-PAN-003 | Application context | Open interview | Applicant/application context visible |
| UAT-PAN-004 | Evaluation | Submit evaluation + recommendation | Evaluation SUBMITTED |
| UAT-PAN-005 | No offer issue | Offer deep link / UI | Cannot issue offers |
| UAT-PAN-006 | No confirmation | `/admissions/confirmed` | Unauthorized / Access denied |
| UAT-PAN-007 | No admin/team | `/admissions/team`, `/admissions/settings` | Access denied |
| UAT-PAN-008 | Nav scope | Sidebar | Dashboard, My Assigned Interviews, Applications |

---

## F. Cross-role security

| Test ID | Scenario | Expected Result |
|---|---|---|
| UAT-SEC-001 | Counsellor cannot Selection/Offer/Confirm/Admin | Denied |
| UAT-SEC-002 | Reviewer cannot CRM lead ops / offer / confirm | Denied |
| UAT-SEC-003 | Panel cannot offer / confirm / team | Denied |
| UAT-SEC-004 | Institution boundary | No cross-institution leakage |
| UAT-SEC-005 | Anonymous protected data | Login required |
| UAT-SEC-006 | Signed-out API/UI | No admissions PII |

---

## G. Master End-to-End — UAT-E2E-001

| Stage | Responsible Role | Precondition | Action | Expected Result | Evidence | Status |
|---|---|---|---|---|---|---|
| Lead | Counsellor / Manager | Institution + offering | Create/open lead | Lead NEW/CONTACTED visible | | NOT TESTED |
| Follow-up | Counsellor | Lead assigned | Create follow-up CALL | OPEN follow-up | | NOT TESTED |
| Call | Counsellor | Follow-up/call path | Log call CONNECTED | Activity recorded | | NOT TESTED |
| Qualification | Counsellor | Contact made | Mark QUALIFIED | Status Qualified | | NOT TESTED |
| Applicant/Application | Counsellor/Manager | Qualified lead | Create/submit application | Application SUBMITTED | | NOT TESTED |
| Documents | Reviewer | Requirements configured | Upload → Under review → Verify | Completeness progresses | | NOT TESTED |
| Eligibility | Reviewer | Docs sufficient | Finalize ELIGIBLE | Gate open | | NOT TESTED |
| Assessment | Manager | If required | Schedule + result | PASS/FAIL/PENDING or N/A | | NOT TESTED |
| Interview(s) | Manager + Panel | If required | Schedule → evaluate → finalize | COMPLETED / N/A | | NOT TESTED |
| Selection | Manager/Admin | Eligible | Record SELECTED | Decision SELECTED | | NOT TESTED |
| Offer | Manager/Admin | Selected | Draft → Issue | ISSUED | | NOT TESTED |
| Offer acceptance | Manager/Admin | Issued | Accept offer | ACCEPTED | | NOT TESTED |
| Confirmation | Manager/Admin | Accepted | Confirm admission | CONFIRMED + admission number | | NOT TESTED |
| Student creation | System via handover | Confirmed | Hand over to Academics | Student profile / user linkage | | NOT TESTED |
| Handover | Manager/Admin | Mapping configured | Complete handover | Handover COMPLETED | | NOT TESTED |
| Academic enrollment | Academics | Handover success | Verify enrolment | ACTIVE academic enrolment | | NOT TESTED |

**Overall E2E Status:** NOT TESTED

---

## H. Recording template (copy per execution)

| Field | Value |
|---|---|
| Test ID | |
| Module | Admissions |
| Role | |
| Scenario | |
| Precondition | |
| Steps | |
| Expected Result | |
| Actual Result | |
| Status | NOT TESTED |
| Severity | |
| Screenshot / Evidence | |
| Remarks | |
| Tested By | |
| Test Date | |
