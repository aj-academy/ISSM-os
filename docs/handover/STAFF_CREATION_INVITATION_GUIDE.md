# Staff Creation & Invitation Guide

**Audience:** College leadership / Admissions operations owner  
**System version:** Production `861fe6e6`  
**Verified:** 2026-11-22 (QA)

## Who can create and invite Admissions staff?

| Role | Can open Team Access? | Can invite / assign Admissions staff roles? |
|---|---|---|
| **Global Super Admin** | Yes | Yes |
| **Admissions Module Admin** | Yes | Yes |
| Staff **Admissions Admin** (`ADMISSIONS_ADMIN`) | **No** (Access Denied) | **No** |
| Admissions Manager / Counsellor / other staff | No | No |

This is **intentional security**, not a defect. Staff role “Admissions Admin” manages admissions work. **Team Access** (invite, role change, suspend) is reserved for platform Module Admin / Global Super Admin.

## Day-one requirement for the college

1. Keep at least **one Global Super Admin** account under college control (password vault).
2. Assign **one Admissions Module Admin** (recommended: Head of Admissions).
3. That Module Admin uses **Admissions → Team** for daily staff invites.

QA evidence (2026-11-22): Before remediation Admissions Module Admin count was **0**. After assignment in QA: **1** (`admissions-admin-ui@issm.test` / QA Admissions Admin PR342).

## How to assign an Admissions Module Admin

1. Sign in as **Global Super Admin**.
2. Open **Super Admin → Users → Module Admins** (`/super-admin/users?category=module-admins`), or bookmark `/super-admin/admins`.
3. On the **Admissions** card, click **Manage Admins** → **Add Admissions Admin**.
4. Search an existing active user (or invite a new identity first via **Users → Invite user**), choose **Campus**, then **Create / Assign**.
5. Confirm the Admissions card shows **Admins ≥ 1**.

**Note:** Platform role labelled “Module Admin” alone is not enough. Team Access requires an **Admissions module** `MODULE_ADMIN` assignment from this workspace.

## How to invite Admissions staff (authorized owner)

1. Sign in as Global Super Admin **or** Admissions Module Admin.
2. Open **Admissions → Team** (`/admissions/team`).
3. Click **+ Add Staff**.
4. Enter official email, name, and Admissions role (Admin / Manager / Counsellor / Reviewer / Panel).
5. Send invitation (Supabase Auth email).
6. New staff opens the invite link → sets password → signs in at `/login` or `/admissions/login`.
7. Confirm they appear as **Active** on Team Access.

## What staff Admissions Admin can still do

Without Team Access, Admissions Admin **can** run day-to-day Admissions:

- Leads, applications, assessments, interviews, counselling notes, fees discussion, offers, confirmations
- Settings / setup (with Manager/Admin staff role)

They **cannot** invite new OS users. Escalate invites to Module Admin / GSA.

## Verified evidence

- Staff Admissions Admin (before Module Admin assignment) → `/admissions/team` → **Access Denied** (by design).
- Global Super Admin → `/admissions/team` → **Team Access** with **+ Add Staff**, 8 staff rows (QA).
- After assigning Admissions Module Admin to `admissions-admin-ui@issm.test` → same user → `/admissions/team` → **Team Access** with **+ Add Staff**, 8 staff (QA, 2026-11-22).
- Error copy updated to say **Module Admin**, not “Admissions Admin”, to avoid confusion.
