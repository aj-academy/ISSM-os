# Biometric Vendor / College Information Required

**Purpose:** Blocker checklist before any ISSM biometric connector implementation  
**Date:** 2026-11-09  
**Rule:** Do not invent brand, protocol, API, credentials, or network layout.

ISSM source discovery found **no** in-repo biometric integration. The college’s live system must be documented by owners/IT/vendor.

---

## 1. Topology & ownership

- [ ] Is biometric attendance currently **live** for staff?
- [ ] Vendor / product name and version (ZKTeco, eSSL, Matrix, other — **fill exactly**).
- [ ] Who owns devices vs software license vs cloud portal?
- [ ] Single campus or multi-campus? Device-to-campus mapping?
- [ ] Teaching and non-teaching on the **same** devices/software?
- [ ] Students on the same devices? (If yes, how are populations separated?)

## 2. Identity & codes

- [ ] Employee number format used on devices (and sample **synthetic** examples).
- [ ] Does it match ISSM `faculty_profiles.employee_id` today?
- [ ] How are new joiners enrolled on devices?
- [ ] How are exits disabled on devices?
- [ ] Can one person have multiple biometric IDs?

## 3. Integration method (pick what exists)

- [ ] Push API / webhook to customer endpoint?
- [ ] Pull API (REST/SOAP) from vendor cloud/server?
- [ ] SDK / Windows service on LAN?
- [ ] Database view / SQL export on vendor server?
- [ ] Flat file (CSV/TXT) drop / SFTP?
- [ ] Manual UI export only?
- [ ] Rate limits, pagination, auth type (API key, OAuth, IP allowlist)?

**Provide:** non-secret endpoint patterns, auth **type** (not production secrets in chat), sample **sanitized** payload of one punch event.

## 4. Event semantics

- [ ] Fields available: device id, person code, timestamp, IN/OUT type, verify mode?
- [ ] Are fingerprint **templates/images** ever exported? (**Prefer no** — ISSM should not ingest them.)
- [ ] Timezone of device clocks? NTP sync?
- [ ] How are offline punches queued and later synced?
- [ ] Duplicate punch behavior?
- [ ] Multiple punches per day — pairing rules used by vendor software today?
- [ ] Cross-midnight shift support in vendor software?

## 5. Current HR/payroll process

- [ ] Which software currently calculates staff present/absent for salary?
- [ ] Is vendor software the system of record for attendance?
- [ ] Any existing CSV import into Excel/Tally/other payroll?
- [ ] Desired future: ISSM replaces vendor attendance reports, or coexists?

## 6. Security & network

- [ ] Where does the connector run (campus VM, cloud, vendor SaaS)?
- [ ] Firewall rules required?
- [ ] Data residency expectations?
- [ ] Retention of raw punches at vendor vs college?
- [ ] Who may authorize ISSM to receive punches?

## 7. Non-functional

- [ ] Expected staff headcount and punch volume/day
- [ ] Sync latency SLA (near-real-time vs daily batch)
- [ ] Support window / escalation contacts
- [ ] UAT device or sandbox availability (**required** before Production)

## 8. Owner decisions required

1. Primary attendance source for payroll: biometric vs manual vs hybrid.
2. Whether ISSM may become system of record for **approved** attendance.
3. Campus isolation rules when staff transfer.
4. Acceptance of “no templates/images” data minimization.
5. Hosting owner for the secure connector.

---

## Minimum viable answers to start Phase B/C design freeze

1. Vendor product name + integration method.  
2. Sample sanitized punch payload.  
3. Employee code scheme vs ISSM `employee_id`.  
4. Campus/device map.  
5. UAT path that is not Production.

Until these are answered, ISSM must not hard-code a device brand or protocol.

---

## Known facts captured 2026-11-10 (still incomplete for live API)

| Item | Value | Confidence |
|---|---|---|
| Brand | eSSL | Owner-provided |
| Model | MB20 | Owner-provided |
| Cloud | eSSL Cloud | Owner-provided |
| Portal UI | https://esslcloud.com/ISSM/Default.aspx | Owner-provided (**not** an API endpoint) |
| Vendor | ESAI Mithra Security Solutions | Owner-provided |
| Vendor phone | 9710444954 | Owner-provided |
| Approved access | Read-only | Owner-provided |
| Available input | Excel / CSV attendance exports | Owner-provided |
| Official API base URL | **Unknown** | Do not invent |
| API auth scheme / schema | **Unknown** | Do not invent |
| Sanitized sample export validated in ISSM | Synthetic daily-summary + raw-punch fixtures only | Real October CSV must not be committed |
| October daily-summary CSV shape (owner brief) | 990 rows / 33 employees / 18 cols / Punch Records / Degination | Real file not present on engineer workstation at implementation time |

### Vendor clarifications still required (daily-summary CSV)

1. Exact meaning of **SE** markers inside Punch Records (skip / special entry / soft punch?).
2. Cross-midnight **NS** shifts: is Out Time on the next calendar day when listed on the same muster date?
3. Whether **No OutPunch** / half-day statuses should ever yield payroll-ready pairs without HR policy rules.
4. Canonical company labels (**ISSM C1**, **ISSM- C2**, **Default**) → ISSM campus mapping approval.
5. Confirm **Degination** spelling is stable in exports (ISSM already accepts it).

ISSM adapter status: **NOT CONNECTED** / **BLOCKED BY VENDOR** until official API docs + authorized test credentials are supplied.
CSV path: raw-punch import remains supported; daily-summary import stores vendor status for review only and does **not** feed payroll.
