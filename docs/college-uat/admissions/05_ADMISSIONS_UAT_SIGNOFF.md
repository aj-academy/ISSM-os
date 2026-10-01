# ISSM College OS — Admissions UAT Sign-Off

| Field | Value |
|---|---|
| Project Name | ISSM College OS |
| Module | Admissions |
| Document | Formal College UAT Acceptance |
| Canonical build reference | `4253626daf6ab8e5feb92b224d0d9792c20dfe4e` (or later approved main) |

---

## 1. UAT Period

| | |
|---|---|
| Start date | __________________ |
| End date | __________________ |
| Sessions held | __________________ |

---

## 2. Environment

| | |
|---|---|
| Environment name | Controlled pre-production / UAT |
| Data used | ☐ Synthetic only ☐ Approved real data (attach approval) |
| Environment separation reviewed | ☐ Yes ☐ No — required before production |

---

## 3. Scope Tested

☐ Authentication & roles  
☐ Command Center  
☐ Lead CRM (desk, workspace, follow-ups, calls)  
☐ Applications journey  
☐ Documents  
☐ Eligibility  
☐ Assessment (or N/A — configuration)  
☐ Interviews / Panel evaluation (or N/A — configuration)  
☐ Selection  
☐ Offers  
☐ Confirmation  
☐ Student handover to Academics  
☐ Reports / export  
☐ Security / role restrictions  
☐ Responsive 1366×768 & 1440×900  

---

## 4. Roles Tested

| Role | Tested | Result |
|---|---|---|
| Admissions Admin | ☐ | PASS / FAIL / BLOCKED / N/A |
| Admissions Manager | ☐ | |
| Counsellor | ☐ | |
| Application Reviewer | ☐ | |
| Panel Member | ☐ | |

---

## 5. Major Workflows Tested

| Workflow | Result |
|---|---|
| Counsellor daily CRM | |
| Application processing | |
| Selection → Offer → Confirmation | |
| Handover → Academic enrollment | |
| Reports | |
| UAT-E2E-001 | |

---

## 6. Open P0

| Issue ID | Summary | Status |
|---|---|---|
| | | |
| **Count** | | **0 required for unconditional accept** |

---

## 7. Open P1

| Issue ID | Summary | Accepted in writing? |
|---|---|---|
| | | ☐ Yes ☐ No |
| **Count** | | |

---

## 8. Accepted P2

| Issue ID | Summary | Planned timing |
|---|---|---|
| | | |

---

## 9. Deferred Features

| Item | Classification |
|---|---|
| Live Email / Resend | DEFERRED — provider |
| WhatsApp Cloud API | DEFERRED — provider |
| Meta / Google / Sheets live connections | DEFERRED — provider |
| Lead Score / Hot-Warm-Cold / Vendor Portal | FUTURE FEATURE |
| Other (list) | |

---

## 10. Known Limitations

- Offer/confirmation workflow does not require live email.
- External communication providers deferred.
- “Today” report boundaries may use UTC until institution timezone is stored.
- Selection is on the application journey (no separate Selection Queue page).
- Team Access is module-admin gated as implemented.

---

## 11. Overall Result

Select one:

- ☐ **ACCEPTED**
- ☐ **ACCEPTED WITH CONDITIONS**
- ☐ **REJECTED — RETEST REQUIRED**

---

## 12. College Remarks

________________________________________________________________

________________________________________________________________

---

## 13. Conditions / Exceptions

(If ACCEPTED WITH CONDITIONS, list mandatory conditions, owners, and due expectations.)

| # | Condition | Owner | Due / Gate |
|---|---|---|---|
| 1 | | | |
| 2 | | | |

---

## 14. Acceptance Statement

By signing below, the parties confirm that Admissions UAT was executed against the agreed scope for ISSM College OS, that results above are accurate, and that the selected Overall Result governs readiness to proceed to **production preparation** (not automatic production cutover).

**READY FOR PRODUCTION PREPARATION** additionally requires: open P0 = 0; open P1 = 0 or formally accepted; critical workflows and roles PASS; security checks PASS; this document signed/recorded.

---

## 15. Signatures

### College Representative

| | |
|---|---|
| Name | |
| Designation | |
| Signature | |
| Date | |

### ISSM Project Representative

| | |
|---|---|
| Name | |
| Designation | |
| Signature | |
| Date | |

### Implementation / Technical Representative

| | |
|---|---|
| Name | |
| Designation | |
| Signature | |
| Date | |
