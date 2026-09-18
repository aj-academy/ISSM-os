# Placements manager demo

Development-only guide for demonstrating the current Placements module.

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

1. Confirm DEV Supabase project and identities are provisioned (`npm run identities:provision` if needed).
2. Seed demo data (idempotent, DEV only):

```bash
npm run placements:demo-seed
```

Expected synthetic codes:

- Companies: `DEMO_NOVA`, `DEMO_ORBIT`, `DEMO_HELIX` (Helix inactive)
- Drives: `DEMO_OPEN_2026` (OPEN), `DEMO_LIVE_2026` (IN_PROGRESS), `DEMO_DONE_2025` (COMPLETED)
- Student profile for `placements-student-ui@issm.test` with TEST programme enrolment

3. Start the app: `npm run dev`
4. Open `http://localhost:3000`

## Recommended 8–10 minute sequence

### 1. Module Gateway (~30s)

- Open `/`
- Point out Academics / Admissions / Placements cards
- Choose **Placements**

**Expected:** `/placements/login` with Official Email, Password, Sign in as

### 2. Placement Head login (~45s)

- Sign in as: **Placement Head**
- Use Placement Head credentials

**Expected:** redirect to `/placements/admin`  
**Sidebar:** Placement Head · Dashboard · Companies · Drives

### 3. Placement Head home (~45s)

- Show the three cards: Companies, Placement Drives, Dashboard
- Mention the flow list (company → drive → eligibility → open → registrations → attendance)

### 4. Companies (~90s)

- Open **Companies**
- Show `DEMO_NOVA`, `DEMO_ORBIT`, and inactive `DEMO_HELIX`
- Optionally open edit on one company (do not invent unsupported fields)

**Expected:** list + empty/filter messaging if filters hide rows

### 5. Placement Drives (~90s)

- Open **Drives**
- Highlight statuses: OPEN / IN_PROGRESS / COMPLETED
- Open `DEMO_OPEN_2026`

### 6. Eligibility (~60s)

- From the drive, open **Eligibility**
- Show rule version + eligible student rows (demo snapshots)
- Emphasize: students cannot edit eligibility

### 7. Drive Attendance (~60s)

- Open `DEMO_LIVE_2026` → **Attendance**
- Show Present / Absent for registered demo students
- Say clearly: this is **placement drive attendance**, not Academic Attendance

### 8. Placement Coordinator (~90s)

- Sign out → Placements login
- Sign in as: **Placement Coordinator**

**Expected:** `/placements/coordinator`  
**Sidebar:** Coordinator · Dashboard · Companies · Drives (no Placement Head admin shell)

- Open Companies or Drives briefly
- Attempt `/placements/admin` → Access denied

### 9. Student login (~60s)

- Sign out → Placements login
- Sign in as: **Student**

**Expected:** `/placements/my-drives`  
**Sidebar:** Dashboard · My drives

### 10. Student My Drives (~60s)

- Show `DEMO_OPEN_2026` (or “No placement drives available” if seed not run)
- Optionally Register once
- Confirm no other students’ data is visible

## Security checks to mention (quick)

| Check | Expected |
|---|---|
| Head → `/super-admin/dashboard` | Denied / login |
| Coordinator → `/placements/admin` | Denied |
| Student → Head/Coordinator admin | Denied |
| Admissions/Academics admin on Placements Head | Denied without PLACEMENTS access |

## What is intentionally out of scope

- Academic Attendance
- Offers / final placement results reporting
- WhatsApp / email sending
- UI redesign

## Demo data commands

```bash
npm run placements:demo-seed
```

Safe for repeated runs. Uses `DEMO_*` codes only on the development Supabase project.
