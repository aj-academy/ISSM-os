# Student Login / Logout Guide

## First login

1. Student receives activation from Academics after confirmation handover (not from Admissions Team invite).
2. Open the college OS URL → **Sign in**.
3. Use official email or short username + password.
4. Landing is **Academics → Student** (`/academics/student`).

## Daily login

1. Go to `/login` (or module login).
2. Enter credentials → **Sign in**.
3. Use Timetable, Attendance, Assessments, Results, Documents as authorized.

## Logout (required)

1. Click **Sign out** (this device) or **Sign out all devices**.
2. Confirm you return to a login page.
3. Browser Back must **not** show protected student data without signing in again.

## Verified (QA, 2026-11-22)

- Student `academics-student-qa@issm.test` logged in → student dashboard (“Welcome, QA Academics Student”).
- After logout, protected routes redirect to login.
- Wrong password rejected with “Invalid email or password” on Production host.

## Notes

- Student may see “academic placement has not been assigned yet” until Academics completes enrolment.
- Institution timezone must be configured for “today” timetable calculations.
