# ISSM Admissions — Production Readiness Checklist

Companion to UAT sign-off. Completing UAT ≠ automatic go-live.

Canonical reference: Final UAT Hardening on main (`4253626…` or later approved).

Mark each item: ☐ Not started · ☐ In progress · ☐ Done · ☐ N/A · ☐ Blocked

---

## A. UAT

- [ ] College UAT package executed (`01`–`10`)
- [ ] Open P0 = 0
- [ ] Open P1 = 0 or written acceptance
- [ ] `05_ADMISSIONS_UAT_SIGNOFF.md` signed (ACCEPTED / WITH CONDITIONS)
- [ ] Issue register archived

---

## B. Environment

- [ ] **DEV** environment identified
- [ ] **UAT / STAGING** environment identified
- [ ] **PRODUCTION** environment identified
- [ ] Current shared pre-production topology **reviewed** — not assumed equal to final real-data production
- [ ] Decision recorded: separate Supabase / project isolation **required / not required / approved**
- [ ] Environment URLs and owners documented (no secrets in git)
- [ ] Feature freeze respected for Admissions until go-live exception process defined

---

## C. Database

- [ ] Production schema migrations applied via approved process
- [ ] RLS enabled on Admissions tables as designed
- [ ] FORCE RLS where expected
- [ ] Backup strategy confirmed
- [ ] No unintended seed/PII from UAT copied to production without approval

---

## D. Security

- [ ] Institution isolation verified
- [ ] Role permissions review (Admin, Manager, Counsellor, Reviewer, Panel)
- [ ] Anonymous access denied to protected Admissions routes/data
- [ ] Server secrets not browser-exposed (`check:bundle-secrets` PASS on release build)
- [ ] Protected document storage confirmed (no public object URLs)
- [ ] Staff access review completed
- [ ] Unused test / UAT accounts disabled or excluded from production
- [ ] Password / identity provisioning process for real staff defined
- [ ] Production identity provisioning runbook ready

---

## E. User Accounts

- [ ] Real college staff list approved
- [ ] Roles mapped to `ADMISSIONS_*` staff codes
- [ ] Module memberships ACTIVE
- [ ] Break-glass admin process defined
- [ ] Offboarding process defined

---

## F. Institution Configuration

- [ ] Institution record correct
- [ ] Programme catalogue aligned with Academics
- [ ] Batches / academic structures available for handover mapping
- [ ] Staff roster complete

---

## G. Admissions Configuration

Validate only items that exist in architecture:

- [ ] Admission Cycles (ACTIVE as needed)
- [ ] Intakes
- [ ] Programme Offerings (OPEN/PAUSED as intended)
- [ ] Lead assignment rules
- [ ] Document requirements per programme/offering
- [ ] Eligibility rules
- [ ] Assessment definitions / programme mappings (or explicitly not required)
- [ ] Interview rounds & criteria (Personal/Faculty/Technical/Management/Custom as configured)
- [ ] Capacity / intake limits as used by product
- [ ] Offering → Academics mapping (batch / semester / section) for handover
- [ ] Required system settings reviewed

---

## H. Storage

- [ ] Private bucket / storage policies for admission documents
- [ ] Upload size/type policy communicated
- [ ] Retention policy agreed

---

## I. Domain / Deployment

- [ ] Production domain / TLS
- [ ] Deployment pipeline ownership
- [ ] Release version tagged
- [ ] Rollback procedure documented

---

## J. Monitoring

- [ ] Error monitoring / logs access
- [ ] Auth failure monitoring
- [ ] Handover failure visibility (NEEDS_RETRY / FAILED)
- [ ] On-call contact for go-live window

---

## K. Backup / Recovery

- [ ] Database backup schedule
- [ ] Restore test evidence (date)
- [ ] RPO / RTO acknowledged by college/project owner

---

## L. Communication Integrations

Mark **DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED** until complete.

| Provider | Owner | Required Account | Required Credential | Domain / Verification | Test Requirement | Go-Live Requirement |
|---|---|---|---|---|---|---|
| Email / Resend | | | *(do not store in git)* | Sending domain | Test send in staging | ☐ Required ☐ Deferred |
| WhatsApp Cloud API | | | | Meta business verification | Test template send | ☐ Required ☐ Deferred |
| Meta Lead Ads | | | | App + page | Test lead ingest | ☐ Required ☐ Deferred |
| Google Ads Lead Forms | | | | GCP / Ads | Test lead ingest | ☐ Required ☐ Deferred |
| Google Sheets | | | | Service account | Test sheet sync | ☐ Required ☐ Deferred |

**Note:** Admissions offer/confirmation workflows can operate **without** live email; outbound messaging is optional until providers are configured.

---

## M. Data Migration / Initial Data

- [ ] Migration scope agreed (leads / applications / none)
- [ ] Mapping validated
- [ ] Duplicate/identity rules understood (Applicant ≠ Application ≠ Student)
- [ ] Cutover checklist signed

---

## N. Training

- [ ] Admin/Manager training
- [ ] Counsellor desk training
- [ ] Reviewer documents/eligibility training
- [ ] Panel evaluation training
- [ ] Quick checklist (`08`) distributed
- [ ] Escalation path for day-1 issues

---

## O. Go-Live Approval

- [ ] UAT sign-off attached
- [ ] Production readiness (this document) reviewed
- [ ] Deferred providers accepted in writing if not live
- [ ] Go-live date / hypercare window agreed
- [ ] Final approval signatures:

| Role | Name | Date | Approve |
|---|---|---|---|
| College | | | ☐ |
| ISSM Project | | | ☐ |
| Technical | | | ☐ |
