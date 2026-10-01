# ISSM Admissions — UAT Issue Register

Use with `10_ADMISSIONS_UAT_ISSUE_REGISTER.csv`.

---

## Purpose

Capture every college or internal observation during UAT.  
**College feedback must NOT directly become development work.** Classify first, then severity, then triage.

---

## Classification (mandatory before work)

| Classification | When to use |
|---|---|
| BUG | Behaviour contradicts approved Admissions scope |
| CONFIGURATION | Missing/incorrect cycles, offerings, document rules, rounds, academic mapping |
| TRAINING / USAGE | Correct product; operator needs guidance |
| DATA ISSUE | Synthetic/migrated data incomplete or wrong |
| UX IMPROVEMENT | Usability/presentation (typically P2) |
| CHANGE REQUEST | Scope change within Admissions |
| FUTURE FEATURE | New capability or deferred integration (e.g. WhatsApp reminders) |

**Example:** “We also want automated WhatsApp reminders.”  
→ **CHANGE REQUEST / FUTURE FEATURE** — **not** UAT FAIL unless WhatsApp live send was explicitly in approved UAT release scope.

---

## Severity

| Code | Name | Go-live rule |
|---|---|---|
| P0 | BLOCKER | Must fix before go-live |
| P1 | MUST FIX BEFORE GO-LIVE | Fix or formal written acceptance |
| P2 | IMPROVEMENT | Plan after UAT as agreed |
| FUTURE FEATURE | Roadmap | Product backlog |

---

## Issue status values

`NEW` | `TRIAGED` | `IN PROGRESS` | `READY FOR RETEST` | `REOPENED` | `CLOSED` | `DEFERRED`

---

## Register columns

| Column | Description |
|---|---|
| Issue ID | e.g. UAT-ISS-001 |
| Date | Report date |
| Reported By | Name |
| Role | Role used when found |
| Module | Admissions (or related) |
| Screen / Route | e.g. `/admissions/leads` |
| Test Case ID | From CSV / role pack |
| Summary | One line |
| Detailed Description | Full narrative |
| Steps to Reproduce | Numbered |
| Expected Result | |
| Actual Result | |
| Severity | P0/P1/P2/FUTURE FEATURE |
| Screenshot / Video | Link/path — no secrets |
| Environment | Pre-prod / UAT id |
| Assigned To | Owner |
| Root Cause | After analysis |
| Resolution | Fix / config / training |
| PR / Commit | If code change post-UAT |
| Retest Result | PASS/FAIL/… |
| Status | Workflow status |
| College Remarks | |
| Closed By | |
| Closed Date | |

---

## Process

1. Log as **NEW** with classification + severity draft.
2. Triage → confirm classification → set **TRIAGED**.
3. Work → **IN PROGRESS** → **READY FOR RETEST**.
4. Retest → **CLOSED** or **REOPENED**.
5. Scope deferrals → **DEFERRED** with roadmap reference (`07`).

---

## Open issues summary (start of college UAT)

| Severity | Count | Notes |
|---|---|---|
| P0 | 0 | Internally verified before package |
| P1 | 0 | Internally verified before package |
| P2 | 0 | Add during college session as found |
| FUTURE FEATURE | — | See roadmap |

Update this table during the UAT window.

---

## Example row (delete before live UAT logging)

See CSV row marked **EXAMPLE — DELETE BEFORE UAT**.
