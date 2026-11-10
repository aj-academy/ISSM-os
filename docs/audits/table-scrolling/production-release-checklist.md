# Production release checklist — application-wide table overflow

## Pre-merge

- [ ] PR targets latest `main`
- [ ] Diff limited to shared scroll CSS, regression tests, and audit docs
- [ ] No migrations / env / secret changes
- [ ] No authorization or business-logic changes
- [ ] Typecheck / lint / unit / build green
- [ ] Fixture Playwright overflow matrix green
- [ ] PR #311 sidebar scroll contracts still green
- [ ] PR #312 smart login not modified
- [ ] PR #314 IssmDataTable behavior preserved (search/sort/page/sticky)

## Pre-deploy (after merge — human only)

- [ ] Authenticated QA smoke on `/super-admin/users` (after GSA password recovery)
- [ ] Spot-check Admissions leads, Academics students, Placements drives for document H overflow
- [ ] Desktop 1920 and laptop 1366: no page-level H scrollbar; table-local H scroll OK
- [ ] Mobile 390: no document H overflow; Actions reachable via table H scroll
- [ ] Sticky headers remain inside table wraps
- [ ] Modals / invite wizard not clipped
- [ ] Vercel preview accepted by owner

## Explicit non-goals for this PR

- Password rotation
- Production deploy automation
- Migrating all Super Admin Pattern F tables onto IssmDataTable
- Redesign of table chrome / brand colors
