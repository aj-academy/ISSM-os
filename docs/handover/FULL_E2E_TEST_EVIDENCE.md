# Full Admissions E2E Test Evidence

**Environment:** QA Supabase `wfjfqrhrvfxhtehipnwv` + local app `http://127.0.0.1:3010` @ SHA `861fe6e6`  
**Date:** 2026-11-22

## Stage results

| Stage | Role | Action | Expected | Observed | Result |
|---|---|---|---|---|---|
| Staff Team deny | Admissions Admin (pre-assign) | Open `/admissions/team` | Access Denied | Access Denied | PASS (by design) |
| Staff Team allow | Global Super Admin | Open `/admissions/team` | Team Access + Add Staff | 8 staff, **+ Add Staff** visible | PASS |
| Module Admin assign | GSA | Users → Module Admins → Admissions | Assign existing user | Assigned `admissions-admin-ui@issm.test` 2026-11-22 | PASS |
| Staff Team allow | Admissions Module Admin | Open `/admissions/team` | Team Access + Add Staff | 8 staff, **+ Add Staff** visible | PASS |
| Module Admin gap | GSA | Module Admins card | Admissions Admins ≥ 1 | Count **1** after assign | PASS |
| Login bad password | Public | Wrong password on Production | Reject | “Invalid email or password” | PASS |
| Staff login | Admissions Admin | Login | Admissions dashboard | Landed Admissions | PASS |
| Leads | Admissions Admin | Open Lead Desk | List + actions | 7 leads, assign/import | PASS |
| Applications | Admissions Admin | Open list | Applications | 3 submitted apps | PASS |
| Assessments | Admissions Admin | Assessment Center | KPIs | 7 tests / 3 active / 2 completed | PASS (UI) |
| Interviews | Admissions Admin | List interviews | Rows | 4 cancelled journey interviews | PASS (list) |
| Counselling | Admissions Admin | Queue | Empty/queue UI | 0 awaiting; notes model | PARTIAL |
| Fees | Code + nav | Fee discussion | Notes only | No payment gateway | PARTIAL (product) |
| Offers | Admissions Admin | Offers list | Rows | 2 offers | PASS (list) |
| Student login | Student | Login | Student home | Welcome + ACTIVE | PASS |
| Student logout | Student | Sign out + revisit | Login wall | Redirect to login | PASS |
| Staff logout | Admissions Admin | Sign out + `/admissions/leads` | Login wall | Redirect to login | PASS |
| Enquiry→…→Handover full chain | Multi-role | Create all stages in order | Complete journey | **Not fully executed this session** (time/safety) | **BLOCKED / NOT COMPLETE** |
| Faculty score submit | Panel | Submit evaluation | Persist scores | NOT EXECUTED | NOT_TESTED |
| Assessment candidate submit | Applicant token | Submit MET | Marks persist | NOT EXECUTED | NOT_TESTED |
| Confirmation→Academics activate | Academics | Finalize handover | Student enrolment | NOT EXECUTED end-to-end | NOT_TESTED |
| Invite email delivery | GSA | Add Staff invite | Email received | NOT EXECUTED (Auth SMTP proof pending) | NOT_TESTED |

## Honest conclusion

Operational shells for leads → applications → assessments/interviews/offers and auth login/logout are verified.  
**A single synthetic candidate was not driven through every mandatory stage in this remediation pass.** Treat full journey as a **remaining manual action** before unsupervised go-live.
