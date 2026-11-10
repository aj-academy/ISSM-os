# ISSM Biometric Integration Discovery

**Mode:** Read-only codebase + non-secret docs search  
**Date:** 2026-11-09  
**Safety:** No device connections, no biometric servers, no live employee/payroll data, no DB connections.

## Executive finding

**No biometric attendance integration exists in the ISSM codebase.**  
The institution may still operate biometric hardware/vendor software **outside** this repository; that cannot be verified from source alone.

Search terms exercised (non-exhaustive): biometric, fingerprint, attendance device, punch, check-in, check-out, employee code, device ID, sync, ZKTeco, eSSL, Matrix, attendance API, attendance import, HRMS.

---

## Answers A–J

| ID | Question | Verified answer |
|---|---|---|
| **A** | Biometric integration code in ISSM? | **ABSENT** — no module, service, API, webhook, or migration for device punches |
| **B** | External vendor software currently used? | **UNKNOWN from repo** — no vendor contract/docs checked in; owner/college must confirm |
| **C** | API routes / webhooks / scheduled imports / DB connectors? | **ABSENT** for biometric/staff punches. Academic attendance export API exists (`src/app/api/attendance/export/route.ts`) — student domain only |
| **D** | Employee biometric IDs stored in ISSM? | **ABSENT** — no biometric/device person-id columns found. Faculty has business `employee_id` only |
| **E** | Tables storing device punches? | **ABSENT** |
| **F** | Integration service outside Next.js? | **UNKNOWN** — not present in this repo; possible external Windows services/vendor cloud not represented here |
| **G** | Device/vendor documentation in project? | **ABSENT** — no ZKTeco/eSSL/Matrix/vendor manuals or connector READMEs found |
| **H** | Integration operational / incomplete / absent? | **ABSENT** in ISSM application |
| **I** | One campus or multi-campus biometric install? | **UNKNOWN** — ISSM supports multi-campus access (`campuses`, `user_campus_access`) but no biometric topology is coded |
| **J** | Exact info needed from college/vendor before build? | See `07-BIOMETRIC-VENDOR-INFORMATION-REQUIRED.md` |

---

## False positives clarified

| Hit | Meaning |
|---|---|
| `questionsFingerprint` (Admissions forms) | Dirty-state hash for form questions — **not** biometrics |
| `checkingDuplicates` / “Checking…” UI copy | Lead/application checks — **not** check-in |
| “Matrix” in docs/UI | Permission/feature matrices — **not** Matrix COSEC devices |
| `employee_code` in some scripts | Naming drift; faculty schema uses **`employee_id`** |
| Academic “attendance” | Student class presence — **not** staff timeclock |

---

## Related but separate systems in ISSM

1. **Academic attendance** — sessions/entries/corrections/college leave for students.
2. **Placement drive attendance** — student PRESENT/ABSENT on drive day.
3. **Faculty profiles** — teaching staff directory with `employee_id` (possible future **mapping key** to vendor employee numbers — not configured today).

---

## Implications for design

1. Do **not** ship manual staff attendance as the primary source until the college confirms biometric is retired or unavailable.
2. Treat biometric as an **external system of record for punches**; ISSM should ingest **events**, not fingerprint templates/images.
3. Implementation must start with a **vendor contract questionnaire** (Phase A), not device assumptions.
4. Brand/protocol/API credentials and network layout are **owner/vendor inputs** — inventing them is forbidden.

## Classification

| Concern | Status |
|---|---|
| Biometric connector in ISSM | NOT_IMPLEMENTED |
| Raw punch storage | NOT_IMPLEMENTED |
| Staff↔device ID mapping | NOT_IMPLEMENTED |
| Sync jobs / webhooks | NOT_IMPLEMENTED |
| Operational biometric product | UNKNOWN (outside ISSM) |
