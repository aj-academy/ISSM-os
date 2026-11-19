# ISSM College OS — Production Classification & Backfill Plan (Read-Only Assessment)

**Date:** 2026-11-19  
**Target Environment:** Production (`ulfpefapjpglqrqbmgxp` — `https://issm-os.vercel.app`)  
**Status:** **DESIGN / MANIFEST ONLY — ZERO PRODUCTION WRITES EXECUTED**  
**Source Evidence:** Read-only Production REST / Auth inventory captured prior to rollout (read-only dumps `qa-and-prod-ro-report.json`, `qa-and-prod-ro-extra.json`, `secdef-and-prod-details.json`).

---

## 1. Current Production Baseline (Verified Read-Only)

| Metric | Observed Production State | Notes |
| --- | --- | --- |
| Institutions | **9 total**: `ISSM` (`fc4973e1-e90b-4fb4-87f0-790646b0f7e0`) + **8** `QA Hub Inst hubqa_*` tenants | Zero users/leads/apps in non-ISSM tenants; each `QA Hub Inst` holds 1 QA vendor row (`admission_vendors` total 8 non-ISSM) |
| Active Campuses (`ISSM`) | `Alagappa` (`ALU`, `e29aa907-6a4b-424d-bdd4-a48fee5127ad`), `Malaysian` (`MUST`, `24bb73ff-5452-4c16-8c42-b0a934445de3`) | Both `ACTIVE` |
| `public.users` / `auth.users` | **74** users in `ISSM`; **0** in non-ISSM tenants | `users.data_class` column does NOT exist yet (`hasDataClassColumn=false`) |
| `data_scopes` / Migration 8 | Not applied yet (`hasDataScopesTable=false`, `scope_id` absent) | Isolation Migrations 1–8 and Phase 2 hardening not yet applied to Production |
| Key Operational Row Volumes | `admission_leads`: **79**, `admission_applications`: **45**, `admission_offers`: **4**, `admission_confirmations`: **3**, `student_academic_enrolments`: **42**, `academic_houses`: **20**, `placement_companies`: **7**, `placement_drives`: **11**, `placement_offers`: **1**, `admission_vendors`: **19** (11 ISSM + 8 QA Hub), `admission_integration_intake_events`: **160** | Student profiles: **30**, Faculty profiles: **5**, Admissions staff memberships: **23**, User roles: **29** |
| Existing `GLOBAL_SUPER_ADMIN`s | `d03ca17f-9ff8-4739-9960-3f8de7ef04b2` (`gsa-ui@issm.test`), `dfafb55d-d763-480b-a4a1-3fa23684b9f0` (`security-gsa@issm.test`) | **CRITICAL:** Both existing GSAs are `@issm.test` developer accounts; zero `REAL` GSA exists yet |

---

## 2. Production 74-User Classification Manifest

Owner approval is required for **every** non-manifest classification before running any `classify_user_data_class(...)` write in Production. Remember: under Migration 2 & Migration 8 semantics, `UNKNOWN` users continue seeing unclassified (`NULL`-scope) and `REAL` institutional data while staying isolated from `TEST` records; `REAL` users see `REAL` and unclassified (`NULL`-scope) records and are strictly isolated from `TEST` records.

### 2.1 Summary Partition (`53 TEST` / `12 REAL candidates` / `9 UNKNOWN`)

| Group | Count | Proposed Target Class & Evidence | Disposition Rule |
| --- | ---: | --- | --- |
| **A. Developer UI / Provisioned Accounts (`*-ui@issm.test`, `must-*-ui@issm.test`)** | **18** | `TEST` (`PROVISION_MANIFEST` / `ADMIN_VERIFIED`) | `gsa-ui`, `admissions-{admin,manager,officer,counsellor,reviewer,panel}-ui`, `academics-{admin,coordinator,faculty,student}-ui`, `placements-{admin,coordinator,student}-ui` (14) + `must-academics-{admin,coordinator,faculty,student}-ui` (4) — note `admissions-admin-ui` and `placements-admin-ui` created mixed genuine + synthetic data (see Section 4!) |
| **B. Security Isolation Fixtures (`security-*@issm.test`)** | **8** | `TEST` (`SEED_SCRIPT` / `ADMIN_VERIFIED`) | `security-{gsa,coordinator-a,coordinator-b,faculty-a,faculty-b,student-a,student-b,inactive-student}@issm.test` |
| **C. Seeded Demo Accounts (`demo.mba.*@issm.test`, `*.demo@issm.example`)** | **17** | `TEST` (`SEED_SCRIPT`) | 3 `@issm.test` MBA demo + 14 `@issm.example` demo profiles (1 signed in Oct 8, 16 never signed in) |
| **D. UAT / Provisioning / Smoke Test Accounts** | **10** | `TEST` (`ADMIN_VERIFIED`) | `uat.probe.create.1790795321960@example.invalid`, `uat-lead-delta@issm.test`, `uat-manual-candidate@issm.test`, 3× `admissions-provisioning-test-*@issm.test`, `qa.web.accept.35976369@issm.test`, `uat.sat.23935542@issm.test`, `vendor.portal.smoke@issm.uat`, `smoke.vendor.dir.85539901@mailinator.com` |
| **E. Invited Genuine College Staff / Vendors (`REAL` candidates)** | **12** | `REAL` (`ADMIN_VERIFIED` / `INSTITUTIONAL_ROSTER`) | Genuine college Admissions / Academics / Vendor users on `@issm.in` / active Gmail accounts (`viswakumar@issm.in`, `madhan.issm@gmail.com`, `issmabinaya@gmail.com`, `sathya.issm@gmail.com`, `saranyaissm01@gmail.com`, `ajacademy2819@gmail.com`, `jackrio0118@gmail.com`, `guruprashanth009@gmail.com`, `balakiruba070205@gmail.com`, `tamilselvam.r28@gmail.com`, `samanandan900021@gmail.com`, `sharmilianandan03082003@gmail.com` / confirm exact 12 with college owner) |
| **F. Ambiguous / Requires Owner Confirmation** | **9** | Keep `UNKNOWN` initially | Early Oct / never-signed-in / ambiguous accounts (`vignesh@issm.in`, `birthmarkbrahma@gmail.com`, `excellentpersonexcelwith@gmail.com`, `jai19112k@gmail.com`, `nikhilesh1303@gmail.com`, `abcd@gmail.com`, `taufikmohamed07@gmail.com`, `sharmilianandan03@gmail.com`, `sharmilianandan3@gmail.com`). Owner to confirm individually whether each is a genuine student/vendor/staff (`REAL`) or early developer test (`TEST`). Keeping them `UNKNOWN` preserves their institution access safely without exposing `TEST` rows. |

> [!WARNING]
> Exact breakdown of the 53 synthetic-domain accounts from `qa-and-prod-ro-report.json`:
> - `ISSM *-ui@issm.test`: **14** (`gsa-ui`, `placements-admin-ui`, `admissions-officer-ui`, `admissions-admin-ui`, `academics-student-ui`, `academics-faculty-ui`, `academics-coordinator-ui`, `academics-admin-ui`, `placements-coordinator-ui`, `placements-student-ui`, `admissions-counsellor-ui`, `admissions-manager-ui`, `admissions-reviewer-ui`, `admissions-panel-ui`)
> - `must-academics-*-ui@issm.test`: **4** (`admin`, `coordinator`, `faculty`, `student`)
> - `security-*@issm.test`: **8** (`gsa`, `coordinator-a`, `coordinator-b`, `faculty-a`, `faculty-b`, `student-a`, `student-b`, `inactive-student`)
> - `demo.mba.*@issm.test`: **3** (`001`, `002`, `003`)
> - `*.demo@issm.example`: **14** (`ananya.krishnan` through `sanjay.varma`)
> - Other synthetic (`uat.probe.*`, `uat-lead-delta`, `uat-manual-candidate`, 3× `admissions-provisioning-test-*`, `qa.web.accept.*`, `uat.sat.*`, `vendor.portal.smoke@issm.uat`, `smoke.vendor.dir.85539901@mailinator.com`): **10**  
> **Check sum:** `14 + 4 + 8 + 3 + 14 + 10 = 53` synthetic-domain accounts (`TEST` candidates) + `21` non-synthetic (`12` confirmed genuine candidates + `9` ambiguous `UNKNOWN`) = **74 total `public.users`**.

---

## 3. Mandatory Bootstrap: Genuine `REAL` Global Super Admin

1. Neither `@issm.test` GSA (`gsa-ui@issm.test`, `security-gsa@issm.test`) may remain `REAL` once isolation is activated, **and** classifying both as `TEST` before creating/promoting a genuine `REAL` GSA would leave Production with zero `REAL` GSAs.
2. **Pre-classification prerequisite:**
   - Provision (or select from verified institutional leadership, e.g., owner-nominated college administrator on institutional/verified email) at least one **genuine `REAL` `GLOBAL_SUPER_ADMIN`** with MFA/verified password and active `ISSM` institutional membership.
   - Classify that bootstrap GSA account to `data_class = 'REAL'` (`INSTITUTIONAL_ROSTER` / `ADMIN_VERIFIED`) **first**, verify login & dashboard access, and ONLY then classify `gsa-ui@issm.test` and `security-gsa@issm.test` to `TEST`.

---

## 4. `REAL` & `TEST` Scope Topology + Prohibition on Naive `created_by` Backfill

### 4.1 Target Scope Registry

- **1 Shared Institutional `REAL` Scope (`ISSM`):**
  - `kind = 'REAL'`, `institution_id = 'fc4973e1-e90b-4fb4-87f0-790646b0f7e0'`, `owner_user_id = NULL`, `label = 'ISSM Institutional REAL Scope'`.
  - Every confirmed `REAL` user in `ISSM` receives membership in this scope (as well as reading unclassified `NULL`-scope legacy institutional rows safely).
- **Private `TEST` Scopes:**
  - Trigger `users_sync_data_scope_membership` automatically creates 1 private `TEST` scope per `TEST` user (plus controlled workflow memberships inside `TEST` only where needed, e.g. dev QA testing, never linked to any `REAL` user).
  - **8 Non-ISSM Vendor-Only Tenants (`QA Hub Inst hubqa_*`):**
    - Contain 0 users and 1 synthetic vendor each (`QA_V_B_*`) plus 8 corresponding `QA_V_A_*` vendors inside `ISSM`.
    - Classify those 16 `QA_V_*` vendor rows (+ `VP-SMOKE-PROD`, `VP-000002` smoke vendor) via explicit deterministic IDs/codes into an isolated `TEST` scope so no `REAL` or `UNKNOWN` user sees them. Never touch `07950112` ("Anand") or `VP-000001` ("pavan").

### 4.2 Why Blanket `created_by` Backfill is FORBIDDEN on Production

Direct read-only inspection proved that developer accounts created **genuine institutional Production records**:

| Developer Account | Genuine College Records Created by This Account | Dummy/Test Records Created by This Account |
| --- | --- | --- |
| `placements-admin-ui@issm.test` (`70c251f2...`) | **7** `placement_companies` (e.g., `Achievers Journal`, `Deloitte`, `aj academy`, etc.), **11** `placement_drives`, **1** `ACCEPTED` `placement_offers` (`9eabc569...`) | Synthetic UAT/open-audience test drives (`OPEN-AUD-1`, `UAT Typed JD ISSM`, etc.) — requires explicit ID list review |
| `admissions-admin-ui@issm.test` (`492ec8d8...`) | **8** `admission_leads`, **3** `CONFIRMED` `admission_confirmations`, genuine `admission_vendors` (`07950112` Anand / `VP-000001` pavan) | Smoke vendor `VP-000002` (`SMOKE Vendor Dir 85539901`), smoke leads |
| `academics-admin-ui@issm.test` (`f27a9ab4...`), `academics-faculty-ui@issm.test` (`752004f8...`) | Institutional curriculum / enrolment / assessments (`Sample`, etc.) | Acceptance quiz runs (`Acceptance Quiz 2026-10-*`), `UAT Final Clean Workflow Assessment` |

**Mandatory Rule:**
1. **NEVER** run an automatic `UPDATE ... SET scope_id = TEST WHERE created_by IN (developer_ids)` on Production. Doing so would hide real Placements companies/drives/offers and confirmed Admissions students from genuine college staff!
2. Instead:
   - Leave genuine/historical rows with **`scope_id = NULL` (or promote explicitly verified institutional rows to `ISSM Institutional REAL Scope`)**. Under Migration 8, both `REAL` and `UNKNOWN` users continue reading `NULL` and `REAL` rows seamlessly, while `TEST` users cannot see them!
   - Backfill **`TEST` `scope_id` ONLY via an owner-reviewed explicit record manifest** matching unambiguously synthetic records:
     - `14` `*.demo@issm.example` & `3` `demo.mba.*@issm.test` & `8` `security-*` student/profile child rows (`student_academic_enrolments`, `academic_attendance_entries`, `placement_registrations`, `placement_student_identities`, etc. whose `student_profile_id` points strictly to a confirmed `TEST` user).
     - `16` `QA_V_A_*/QA_V_B_*` QA Hub vendors + `VP-SMOKE-PROD` + `VP-000002` smoke vendor + their `admission_integration_intake_events` (`is_test = true` or linked to synthetic vendor/lead).
     - Explicit owner-approved list of `Acceptance Quiz *`, `UAT *`, `uat.probe.*`, `SMOKE *` test leads, assessments, and test drives (`OPEN-AUD-1`, etc.) where zero genuine students are enrolled.

---

## 5. Production Rollout Sequence (Per-Table & Dependency Order)

> [!IMPORTANT]
> **Blocked Production Versions:** `20261026120000`, `20261030170000`, `20261030180000`, `20261031120000` are permanently blocked by `scripts/lib/refuse-production-blocked-migrations.mjs` (historical equivalence). Never execute or modify those versions against Production.

Execute Production rollout only during a scheduled maintenance window after taking a **verified physical backup / PITR restore point** and approving each gate separately:

1. **Gate P1 — Pre-flight & Backup:**
   - Capture Production backup + logical row-count digest + explicit ID list review for test-only assessments/drives/leads/vendors.
   - Verify no Production env vars leak; confirm outbound email/WhatsApp kill switches remain respected (`TEST` live delivery blocked).
2. **Gate P2 — Foundation Isolation Migrations (Zero Behavioral Lockout):**
   - Apply prerequisite data-class, scope-registry, and student-link migrations (`20261116180000`–`20261118120000` range, excluding any already-applied/blocked versions).
   - Verify `users.data_class` defaults to `'UNKNOWN'` for all 74 accounts (preserving full existing Production functionality).
3. **Gate P3 — Genuine `REAL` GSA Bootstrap + Verified User Classification:**
   - Bootstrap/verify genuine college `REAL` `GLOBAL_SUPER_ADMIN`.
   - Create `ISSM Institutional REAL Scope`.
   - Classify the approved `12` genuine college staff/vendor accounts to `REAL`, `53` confirmed developer/seed/smoke accounts to `TEST`, and leave `9` ambiguous accounts as `UNKNOWN` until owner confirms each one.
4. **Gate P4 — Coordinated Isolation + Migration 8 + Curated Explicit-ID Backfill:**
   - Apply `20261119100000_isolation_pre_m8_rls_and_attendance_lock.sql` (`audit_logs` RLS, `academic_attendance_entries_enforce_lock` backfill exemption, identity RPC fixes).
   - Apply `20261116220000_operational_scope_guard.sql` (Migration 8 across all 88 tables).
   - Run **curated explicit-ID backfill** (assigning `TEST` `scope_id` ONLY to verified dummy/smoke/student-owned test rows and leaving all genuine/mixed rows `NULL` or `REAL`). Verify zero `ATTENDANCE_SESSION_LOCKED` blockers on `academic_attendance_entries`.
   - Apply `20261119110000_isolation_post_m8_rpc_and_storage_scope.sql` (hardens all vulnerable `SECURITY DEFINER` RPCs and all 12 `storage.objects` policies across 5 buckets).
5. **Gate P5 — Deploy Hardened Application Code + Live Smoke Verification.**

---

## 6. Production Smoke Verification & Rollback Plan

### 6.1 Post-Rollout Verification Checklist
- [ ] Bootstrap `REAL` GSA logs in on `https://issm-os.vercel.app`, sees all genuine college users, genuine vendors (`07950112`, `VP-000001`), genuine Placements drives/offers (`Achievers Journal`, `Deloitte`, accepted offer `9eabc569`), and `REAL`/`NULL` audit logs — and sees **0** `@issm.test` / `@issm.example` / `QA_V_*` / `SMOKE` rows.
- [ ] Genuine `REAL` Admissions staff sees real leads/applications/confirmations and cannot access `TEST` Storage documents or `TEST` vendors.
- [ ] Confirmed dual-module student accesses Academics & Placements under a single login cleanly.
- [ ] Classified `TEST` developer account logs into an isolated `TEST` sandbox, sees **0** real students/leads/drives/audit logs, and cannot trigger live email/WhatsApp sends (`liveDeliveryDecision` / `assertCommunicationDeliveryAllowed` fails closed).
- [ ] `check-production-blocked-migrations` passes (`status=OK`) with the 4 historical-equivalence versions unexecuted.

### 6.2 Rollback Plan
- **Application rollback:** Re-promote previous immutable Vercel deployment.
- **Database rollback (if needed inside/immediately after maintenance window):** Restore Production from the pre-P2 Supabase PITR checkpoint / physical backup recorded in Gate P1 (forward-only compensating SQL preferred over partial schema drops).
