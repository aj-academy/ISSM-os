# Placements manager demo

Development-only guide for demonstrating the current Placements module
(Phases 1–7: companies through selection stages).

**Do not include or share passwords in this document.** Credentials live in
gitignored `.env.identities.local` (`DEV_PLACEMENTS_*`).

## Accounts (role only)

| Demo step | Account type | Email (dev) | Expected landing |
|---|---|---|---|
| Placement Head | MODULE_ADMIN | `placements-admin-ui@issm.test` | `/placements/admin` |
| Placement Coordinator | PLACEMENT_COORDINATOR | `placements-coordinator-ui@issm.test` | `/placements/coordinator` |
| Student | STUDENT | `placements-student-ui@issm.test` | `/placements/my-drives` |

Passwords: local `.env.identities.local` only.

## Prep before the meeting

1. Confirm DEV Supabase project `ulfpefapjpglqrqbmgxp` and identities are provisioned.
2. Seed demo data (idempotent, DEV only):

```bash
npm run placements:demo-seed
```

Expected synthetic codes on `DEMO_LIVE_2026` (and related drives):

| Area | Demo values |
|---|---|
| Companies | `DEMO_NOVA`, `DEMO_ORBIT`, `DEMO_HELIX` (Helix inactive) |
| Drives | `DEMO_OPEN_2026` (OPEN), `DEMO_LIVE_2026` (IN_PROGRESS), `DEMO_DONE_2025` (COMPLETED) |
| Assessments | `DEMO Technical Assessment` (**Results published**), `DEMO Aptitude Draft` (**Draft**) |
| Selection stages | `DEMO Screening Round` (**Results published**), `DEMO Technical Interview` (**Results draft**), `DEMO HR Interview` (**Draft**) |
| Student | `placements-student-ui@issm.test` — published assessment + published screening decision |

3. Start the app: `npm run dev`
4. Open `http://localhost:3000`

## Recommended ~12 minute sequence

### Placement Head

#### 1. Module Gateway (~20s)

- Open `/`
- Choose **Placements**

**Expected:** `/placements/login`

#### 2. Sign in as Placement Head (~30s)

- Sign in as: **Placement Head**

**Expected:** `/placements/admin`  
**Sidebar:** Placement Head · Dashboard · Companies · Drives  
*(Assessments and selection stages open from each drive row — not top-level nav.)*

#### 3. Dashboard / Head home (~30s)

- Show summary cards and links to Companies / Drives
- State the flow: company → drive → eligibility → registration → attendance → assessments → selection

#### 4. Companies (~60s)

- Open **Companies**
- Show `DEMO_NOVA`, `DEMO_ORBIT`, inactive `DEMO_HELIX`

#### 5. Drives (~45s)

- Open **Drives**
- Highlight OPEN / IN_PROGRESS / COMPLETED
- Focus on **`DEMO_LIVE_2026`** for the rest of the Head walkthrough

#### 6. Eligibility (~45s)

- Drive → **Eligibility**
- Show eligible demo snapshots
- Emphasize: students cannot edit eligibility

#### 7. Registrations (~30s)

- Drive → **Registrations**
- Show REGISTERED demo students

#### 8. Drive Attendance (~45s)

- Drive → **Attendance**
- Show Present / Absent
- Say clearly: **placement drive attendance**, not Academic Attendance

#### 9. Assessments (~60s)

- Drive → **Assessments**
- Show `DEMO Technical Assessment` (Results published) and `DEMO Aptitude Draft` (Draft)
- Open published assessment results (demo student QUALIFIED)

#### 10. Selection Stages (~90s)

- Drive → **Selection stages**
- Show three lifecycle states:
  - **DEMO Screening Round** — Results published
  - **DEMO Technical Interview** — Results draft (operational)
  - **DEMO HR Interview** — Draft (upcoming)
- Show candidates and decisions on the published / draft stages
- Explain: only Placement Head can **publish** stage results (Coordinator cannot)

#### 11. Publish / visibility (~30s)

- Published assessment + published screening decision are what the student will see
- Draft aptitude / draft HR stage stay invisible as outcomes to the student

### Placement Coordinator

#### 12. Sign in as Coordinator (~45s)

- Sign out → Placements login → **Placement Coordinator**

**Expected:** `/placements/coordinator`  
**Sidebar:** Coordinator · Dashboard · Companies · Drives

- Open Companies / Drives / `DEMO_LIVE_2026` children briefly
- Confirm publish controls are hidden or denied for assessment / selection publish
- Attempt `/placements/admin` → Access denied
- Attempt `/super-admin/dashboard` → Denied / login

### Student

#### 13. Sign in as Student (~30s)

- Sign out → Placements login → **Student**

**Expected:** `/placements/my-drives`  
**Sidebar:** Dashboard · My drives · My assessments · My selection status

#### 14. My Drives (~45s)

- Show eligible / registered demo drives (e.g. OPEN drive for live register if needed)
- Confirm no other students’ data

#### 15. My Assessments (~45s)

- Open **My assessments**
- Show published technical outcome (QUALIFIED)
- Draft assessment must not expose a final unpublished score as published

#### 16. My Selection Status (~45s)

- Open **My selection status**
- Show published screening outcome
- Unpublished / draft stage decisions must not appear as final published results

## Security checks to mention (quick)

| Check | Expected |
|---|---|
| Head → `/super-admin/dashboard` | Denied / login |
| Coordinator → `/placements/admin` | Denied |
| Coordinator publish assessment / selection | Hidden or server denied |
| Student → Head/Coordinator admin | Denied |
| Student sees only own published outcomes | Yes |

## What is intentionally out of scope

- Academic Attendance
- Offers / final placement offers CRM
- Online exam engines
- WhatsApp / email sending
- UI redesign

## Demo data commands

```bash
npm run placements:demo-seed
```

Safe for repeated runs. Uses `DEMO_*` codes only on the development Supabase project.
Phase 6/7 rows are created via Placement Head RPCs after the base SQL seed.
