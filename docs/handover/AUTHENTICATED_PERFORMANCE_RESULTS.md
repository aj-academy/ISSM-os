# Authenticated Performance Results

**Date:** 2026-11-22  
**Host:** Local QA-bound Next (`127.0.0.1:3010`) on SHA `861fe6e6`  
**Method:** Playwright 3-sample matrix (`scripts/qa/.tmp-blocker-gsa-team-perf.json`)  
**Caveat:** Dev/Turbopack cold compiles inflate timings. These are **not** Production SSR SLAs.

## Production public (unauthenticated) — earlier audit

| URL | Code | p50 ms |
|---|---|---|
| `/login` | 200 | 211 |
| `/admissions/login` | 200 | 189 |
| `/admissions/dashboard` | 307 redirect | 142 |
| `/admissions/leads` | 307 redirect | 130 |

## Authenticated QA — Admissions Admin (3 samples, ms)

| Page | p50 | p95 | Denied? |
|---|---:|---:|---|
| Dashboard | 21764 | 26472 | No |
| Leads | 9278 | 10885 | No |
| Applications | 10089 | 10479 | No |
| Assessments | 5774 | 12109 | No |
| Interviews | 6332 | 8174 | No |
| Counselling | 8080 | 12528 | No |
| Fees | 9249 | 13251 | No |
| Offers | 6634 | 8752 | No |
| Confirmed | 10139 | 10266 | No |
| Team (Module Admin) | 8748 | 13935 | No (PASS after assign) |

## GSA smoke

| Page | ms | Notes |
|---|---:|---|
| `/admissions/team` | 6078 | Team Access OK |
| `/super-admin/users` | 7431 | OK |
| `/super-admin/users?category=module-admins` | 5464 | Module Admins workspace OK |

## Student

| Page | p50 | Notes |
|---|---:|---|
| `/academics/student` | (see JSON) | Login succeeded |

## Bottlenecks (dev only)

- Cold route compile on first visit (Next Turbopack) — multi-second.
- Do not treat these p50s as Production regressions without Vercel authenticated sampling.
- Logout protection sample for Admin showed incomplete redirect in one matrix run; browser manual logout/revisit previously PASS.
