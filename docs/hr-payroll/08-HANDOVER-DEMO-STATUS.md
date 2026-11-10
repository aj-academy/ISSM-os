# HR / Biometric handover demo status

**Branch:** `feature/hr-payroll-biometric-foundation`  
**Date:** 2026-11-10  
**Rule:** Labels below are authoritative. Do not present unfinished work as live.

| Capability | Status |
|---|---|
| Discovery docs (01–07) | IMPLEMENTED (documentation) |
| HR employee / department / designation / device / map / raw event schema | IMPLEMENTED (migration prepared) |
| QA migration applied | NOT PRODUCTION READY / awaiting explicit QA approval |
| GSA HR navigation (`/super-admin/hr`) | IMPLEMENTED (DEMO ONLY) |
| Employee directory UI | IMPLEMENTED (DEMO ONLY; empty until schema applied + seed) |
| CSV attendance import preview / validation / dedupe | IMPLEMENTED |
| CSV import commit to database | IMPLEMENTED (GSA confirm; requires applied HR schema; no Production writes) |
| Attendance records dashboard | IMPLEMENTED (DEMO ONLY; punches only — no present/absent/late) |
| Official eSSL API adapter | NOT CONNECTED / BLOCKED BY VENDOR (interface present, disabled) |
| Live eSSL MB20 sync | NOT CONNECTED |
| Attendance policy / missing-punch classification | NOT IMPLEMENTED |
| Leave workflow | NOT IMPLEMENTED |
| Salary structure UI | NOT IMPLEMENTED |
| Payroll engine UI / approvals / payslips | NOT IMPLEMENTED |
| Payroll anti-double-LOP contracts | IMPLEMENTED (unit tests only) |
| PF / ESI / PT / TDS | NOT IMPLEMENTED |
| Production readiness | NOT PRODUCTION READY |

## Vendor

- Brand/model: eSSL MB20
- Portal (UI only): https://esslcloud.com/ISSM/Default.aspx
- Vendor: ESAI Mithra Security Solutions / 9710444954
- Approved access: read-only exports
- Fingerprint templates/images: must not be stored

## Authorization notes (demo foundation)

- **GSA institution-scoped HR access is intentional** for this phase: RLS requires `is_super_admin()` (alias of `is_global_super_admin()`) **and** `institution_id = current_app_user_institution_id()`.
- **Campus isolation is not implemented** in RLS yet; `primary_campus_id` / device `campus_id` are data fields for display/filter only.
- Table privileges follow ISSM `REVOKE`/`GRANT` least privilege; raw attendance events are append-only (`SELECT`/`INSERT` only for `authenticated`).
- Application path uses `requireGlobalSuperAdmin` + authenticated Supabase client (RLS enforced). No payroll/salary tables exist yet, so none are broadly readable.
- Module catalogue row `HR` remains **INACTIVE** (not Production-activated).

## Safety

- Desktop dirty tree untouched
- Scrolling hotfix branch not modified
- No Production DB/Auth/env/deploy changes
- Academic and placement attendance untouched
