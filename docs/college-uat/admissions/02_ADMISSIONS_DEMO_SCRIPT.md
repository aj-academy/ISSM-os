# ISSM Admissions — College Demo Script

| Field | Value |
|---|---|
| Duration | 30–45 minutes |
| Audience | College stakeholders + ISSM presenter |
| Data | Synthetic / demo only |
| Build basis | Canonical main at Final UAT Hardening |

**Presenter rules**

- Follow route and button names exactly as in the product.
- Do not invent metrics, reports, or integrations.
- If a stage is not configured for the demo programme, say **CONFIGURATION DEPENDENT / NOT REQUIRED**.
- Never show storage URLs, service keys, or passwords.
- State clearly when a provider is **DEFERRED**.

---

## Section 1 — Introduction (3–4 min)

**Say:**

> ISSM Admissions is not just a lead tracker. It manages the full admission lifecycle from enquiry through counselling, application processing, selection, offer, confirmation, and student handover into Academics.

**Show:** Module home → Enter Admissions → `/admissions/login`.

**Brief roles:**

| Role | One-line purpose |
|---|---|
| Admissions Admin / Manager | Oversee pipeline; selection, offers, confirmation, setup |
| Counsellor | Daily lead work — follow-ups, calls, qualification |
| Application Reviewer | Documents + eligibility |
| Panel Member | Interview evaluation only |

**Identity principles (30 seconds):**

- Applicant ≠ Application (one applicant, many applications possible).
- Application ≠ Student (student exists only after confirmation + handover).
- Handover targets **canonical Academics** — no duplicate admissions-student system.

---

## Section 2 — Admin / Manager Command Center (5–6 min)

**Login as Manager or Admin** → `/admissions/dashboard` (Command Center).

**Demonstrate what is actually on screen (role variant):**

1. Header shortcuts: Leads, Follow-ups / My Work, Applications (Team if permitted).
2. KPI strip (examples depending on role): leads / applications / selected / offers / confirmed — or reviewer/panel variants.
3. Conversion funnel: Leads → Applications → Eligible → Interviewed → Selected → Offers → Confirmed.
4. Today’s work: Today’s Follow-ups, Overdue Follow-ups, Call Follow-ups Today, Tasks Due Today.
5. Process queues: Pending Documents, Pending Eligibility, Upcoming/Assigned Interviews, Pending Handovers.
6. Needs Attention cards (Unassigned Leads, Open Tasks, etc., as shown).
7. Performance blocks: Top Programmes / Sources / Counsellors where shown → link to Reports.

**Do not invent KPIs that are not rendered.**

**Optional quick open:** Reports (`/admissions/reports`), Confirmed / Handover (`/admissions/confirmed`), Offers (`/admissions/offers`).

---

## Section 3 — Counsellor daily workflow (6–7 min)

**Login as Counsellor** → Command Center (counsellor-scoped) → **Leads** (`/admissions/leads`) — Lead Command Desk.

**Demonstrate:**

1. Search and filters / queues (e.g. My, Needs follow-up, Overdue, Unassigned as available).
2. Open a lead → Lead Workspace (drawer/detail).
3. Lead overview: status (New / Contacted / Follow-up / Qualified / …), source attribution.
4. Journey / communication context (note: external providers remain deferred).
5. Create / complete a **Follow-up** (`CALL` / WhatsApp / Email / In person / Other; statuses Open / Completed / Cancelled).
6. **Log call** with outcome: Attempted, Connected, No answer, Busy, Callback requested.
7. Schedule next follow-up if relevant.
8. Qualification → move lead toward Qualified / Converted path as data allows.
9. Application context / conversion where the lead already has an application.

**Explain:** This is the counsellor’s daily operating surface — desk → workspace → follow-up → call → application progress.

---

## Section 4 — Application journey (4–5 min)

**Open** `/admissions/applications` → open a synthetic application (e.g. demo “UAT” applicant).

**Show:**

- Applicant summary and Application ID
- Programme / intake
- **Current Stage** and **Next Action**
- Blockers (if any)
- Admission journey stepper: Application → Documents → Eligibility → Assessment → Interview → Selection → Offer → Confirmation → Handover
- Tabs: Overview, Documents, Eligibility, Assessment, Interview, Selection, Offer, Confirmation, Handover, Communications, History

---

## Section 5 — Documents (3 min)

**Path:** Application → Documents tab and/or `/admissions/queues/documents`.

**Show:**

- Requirement checklist (Required / Optional)
- States: Missing, Uploaded, Under review, Verified, Rejected — resubmission required
- Actions (as role allows): Mark under review, Verify, Reject / request resubmission
- Versioning / resubmission conceptually
- Private storage: files are not public URLs — do not open raw storage paths

**Reviewer login (optional switch):** Documents + Eligibility queues only in nav.

---

## Section 6 — Eligibility (2–3 min)

**Path:** Eligibility tab or `/admissions/queues/eligibility`.

**Show statuses:** Pending, In review, Eligible, Conditionally eligible, Not eligible, Pending information.

**Actions:** Start eligibility review → Finalize decision / Save (authorized roles).

**Gate note:** Assessment / Interview typically proceed when Eligible or Conditionally eligible.

---

## Section 7 — Assessment (2 min)

**Path:** `/admissions/queues/assessments` or Assessment tab.

**Explain:** Assessment names are **institution-configured**. Types in product include MET, Aptitude, Written Test, Custom.

**Show for the demo programme:**

- Required / Optional / Not required
- Schedule attempt / Record result (Pass / Fail / Pending) if data exists

If not configured: say **NOT REQUIRED / CONFIGURATION DEPENDENT**.

---

## Section 8 — Interviews (3 min)

**Path:** `/admissions/interviews` or Interview tab.

**Explain:** Backend supports **institution-configured multi-round interviews**.

**Built-in round type labels:** Personal, Faculty, Technical, Management, Custom.  
(College may name rounds differently in setup — use **labels shown in the demo environment**.)

**Show:** Schedule / status (Scheduled, In progress, Completed, Cancelled, No show), panel assignment where visible.

---

## Section 9 — Panel role (3 min)

**Login as Panel Member.**

**Nav should show:** Dashboard, My Assigned Interviews (`/admissions/interviews?filter=assigned`), Applications.

**Demonstrate:**

1. Open assigned interview (or show empty state honestly if none assigned).
2. Application context + round details.
3. Evaluation: Submit evaluation; recommendation Recommend / Hold / Not recommend (as UI labels).

**Explicitly verify Panel does NOT get:** Issue offer, Confirm admission, Team, Settings, Admin management in primary navigation. Deep links to Team/Confirmed should deny unauthorized access.

---

## Section 10 — Selection (2 min)

**As Admin/Manager** on Application → Selection.

**States:** PENDING, SELECTED, WAITLISTED, REJECTED, HOLD.

**Action:** Record decision.

**Say:** Only Admissions Admin / Manager (selection managers) may record selection — not Counsellor / Reviewer / Panel.

---

## Section 11 — Offer (3 min)

**Path:** Offer tab / `/admissions/offers`.

**States:** DRAFT, ISSUED, ACCEPTED, DECLINED, EXPIRED, WITHDRAWN.

**Actions:** Create draft offer → Issue offer → Accept / Decline / Withdraw / Reissue as new draft / Print (as available).

**Say clearly:**

> Email delivery provider is currently **deferred**. The offer **workflow itself** does not depend on email being configured. Colleges can still operate issue / accept / confirm using in-app actions.

---

## Section 12 — Confirmation (2 min)

**Path:** Confirmation tab / `/admissions/confirmed`.

**Show:** Prerequisite checks → **Confirm admission** → status Confirmed → **Admission Number**.

**Action labels:** Confirm admission, Cancel confirmation (authorized roles only).

---

## Section 13 — Student handover (3 min)

**Path:** Handover tab / confirmed admission detail.

**Demonstrate (or narrate with existing completed synthetic record):**

- Student Created / identity resolution outcome
- Registration / academic linkage fields as shown
- **Hand over to Academics** / Retry Handover / Re-check identity
- Handover statuses: Pending, Completed, Failed, Needs review, Needs retry

**Say:**

> Admissions does not keep a duplicate student master. After confirmation, the student is handed into the **canonical Academic structure** (student profile + academic enrolment).

---

## Section 14 — Reports (3–4 min)

**Path:** `/admissions/reports` (Admin/Manager; Counsellor sees self-scoped reports).

**Show only reports that exist:**

| Report ID | Label |
|---|---|
| FUNNEL | Admissions Funnel |
| COUNSELLOR | Counsellor Performance |
| SOURCE | Primary Lead Source Performance |
| PROGRAMME | Programme Performance |
| LEAD | Lead Report |
| APPLICATION | Application Pipeline |
| INTERVIEW | Interview Report |
| SELECTION | Selection Report |
| OFFER | Offer Report |
| CONFIRMED | Confirmed Admissions |
| FOLLOWUP | Follow-up Report |
| CALL | Call Activity |
| TASK | Task Report |
| IMPORT | Import Performance |

**Export:** CSV / XLSX via export route; Print / Save as PDF in UI.  
**Filters:** date presets (Today, Last 7/30 days, This/Previous month, Custom); cycle where supported.

Note: “Today” uses UTC day boundaries unless institution timezone storage is later added.

---

## Section 15 — Close (2–3 min)

**Complete:**

- Full Lead → Academics handover workflow (phases 1–5D + hardening)
- Five-role authentication and role dashboards
- CRM command desk, application journey, reports
- Security model: selection/offer/confirmation reserved to Admin/Manager

**Deferred:**

- Live Email, WhatsApp, Meta, Google, Sheets provider connections
- Lead score / Hot-Warm-Cold / Vendor portal and other roadmap items (`07`)

**Ask college to test:** role packs in `03` / checklist `08` / CSV `09`.

**Feedback:** log in Issue Register with classification (Bug vs Change Request vs Future Feature).

**Sign-off:** use `05_ADMISSIONS_UAT_SIGNOFF.md` — ACCEPTED / ACCEPTED WITH CONDITIONS / REJECTED — RETEST REQUIRED.

**Q&A** (remaining time).
