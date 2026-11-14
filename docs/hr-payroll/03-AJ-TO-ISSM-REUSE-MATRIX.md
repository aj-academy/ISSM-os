# AJ → ISSM Reuse / Adaptation Matrix

**Mode:** Conceptual reuse planning only  
**Date:** 2026-11-09  

## AJ document availability

Named AJ reference files were **not found** in `C:\Users\Pavanesh\Desktop\ISSM`:

- `AJ-HR-PAYROLL-AS-IS-ARCHITECTURE.md`
- `AJ-HR-PAYROLL-WORKFLOW-MATRIX.md`
- `AJ-HR-PAYROLL-DATABASE-MAP.md`
- `AJ-HR-PAYROLL-REUSE-RECOMMENDATIONS.md`

This matrix uses the **owner-provided AJ summary** in the discovery brief, not copied AJ schema files.

**Rule:** Do **not** copy AJ tables, calculations, or permissions into ISSM. Adapt patterns to ISSM tenancy, authz, and biometric-first attendance.

---

## AJ known shape (from owner brief)

| Area | AJ has | AJ limitation |
|---|---|---|
| Stack | Next.js + Supabase | — |
| Employee Master | Yes | — |
| Attendance policies / holidays / leave | Yes | No biometric device connector |
| Salary structures (effective-dated) | Yes | — |
| Payroll period lifecycle / payslips / reports | Yes | LOP may double-count; joiner/leaver proration incomplete |
| PF/ESI/PT/TDS | — | Not implemented |
| Payroll engine tests | — | Lacking |
| Manager approval | — | Incomplete |
| Automation | Yes | — |

---

## Reuse matrix

| AJ concept | Reuse in ISSM? | Adaptation required |
|---|---|---|
| Next.js + Supabase modular app | **YES (pattern)** | Follow ISSM module gateway, RLS, GSA vs institution roles |
| Employee Master | **ADAPT** | Link to `users` + optional `faculty_profiles`; add non-teaching employees; campus via `user_campus_access` / employment assignments |
| Attendance policies | **ADAPT** | Policies apply to **staff** domain only; never reuse student academic attendance tables |
| Holiday calendar | **ADAPT** | Institution/campus scoped; separate from `academic_attendance_college_leave` |
| Leave approvals | **ADAPT** | New HR leave entities; distinct from student OD / session `FACULTY_LEAVE` |
| Effective-dated salary structures | **ADAPT (pattern)** | Rebuild with ISSM authz; no AJ table clone |
| Payroll period lifecycle | **ADAPT (pattern)** | Maker-checker; lock; snapshot from **approved** attendance only |
| Private payslips | **ADAPT (pattern)** | Private storage + IDOR-proof access like ISSM document patterns |
| Reports / export | **ADAPT** | Follow ISSM export/authz conventions |
| Automation / cron | **ADAPT** | Follow ISSM controlled background job patterns (Admissions cron style) |
| Biometric connector | **NEW for both** | AJ lacks device connector; ISSM must design vendor-agnostic ingestion |
| PF/ESI/PT/TDS | **DEFER** | Disabled until legally verified rule packs |
| AJ LOP / proration formulas | **DO NOT COPY** | Independently specify + unit-test ISSM engine |
| AJ permission model | **DO NOT COPY** | Map to ISSM `user_module_access` / HR roles + least privilege |

---

## What ISSM already supplies (prefer over AJ)

| ISSM asset | Use for HRMS |
|---|---|
| Institution + campus model | Tenant and campus isolation |
| `users` ↔ Auth | Login identity |
| `faculty_profiles.employee_id` | Candidate teaching employee business key / biometric map candidate |
| Module activation pattern | Future `HR` module (currently INACTIVE placeholder) |
| GSA platform | Enable institution HR admins; not salary access by default |
| Audit patterns | Extend for pay-affecting changes |
| Academic attendance | **Boundary only** — keep out of payroll |

---

## Explicit non-goals

1. Do not migrate AJ production data into ISSM.
2. Do not share AJ Supabase projects or secrets with ISSM.
3. Do not treat AJ “attendance” as biometric-validated without an ISSM connector.
4. Do not grant ISSM Module Admins salary/bank visibility by default because AJ did.

---

## Recommendation

Treat AJ as a **workflow checklist and UX reference**, not a schema dump. ISSM’s differentiator and constraint is **biometric-integrated staff attendance** plus multi-campus institutional OS identity — design those first, then layer a **tested** payroll engine.
