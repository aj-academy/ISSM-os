# Day-One Operations Checklist (23 Nov 2026 target)

## Before opening to college staff

- [ ] Confirm Production SHA matches approved release (`861fe6e6` or later approved).
- [ ] Confirm Global Super Admin credentials are in college vault (not only vendor laptop).
- [ ] Assign **≥1 Admissions Module Admin** (Super Admin → Users → Manage access).
- [ ] Smoke: Module Admin opens **Admissions → Team** and sees **+ Add Staff**.
- [ ] Smoke: Counsellor opens Leads; Admissions Admin opens Applications.
- [ ] Review Email Center for new FAILED jobs (ignore historical Oct “provider not configured” if no new ones).
- [ ] Confirm Admissions workers GHA still succeeding.
- [ ] Brief staff on fee collection **offline** and counselling **notes** (no payment/calendar products).
- [ ] Academics ready to activate confirmed students (batch/semester/section).

## First-hour checks after go-live

- [ ] Create/invite one test staff (Module Admin/GSA) → invite email arrives → password set → login.
- [ ] Create one synthetic lead → assign → follow-up note.
- [ ] Open one application detail → document queue reachable.
- [ ] Student test login/logout if any confirmed students exist.
- [ ] No unexpected Access Denied on operational pages for authorized roles.

## Escalate immediately if

- Team Access denied for the designated **Module Admin** (not staff Admissions Admin).
- New email FAILED with CONFIG_ERROR (“provider not configured”).
- Staff cannot login after invite acceptance.
- Cross-campus or cross-student data visible incorrectly.
