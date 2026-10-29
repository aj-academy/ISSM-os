# Track B — Responsive coverage matrix

Branch: `feature/mobile-academics`  
Breakpoint contract: `max-width: 1024px` drawer / `min-width: 1025px` desktop unchanged.

Statuses:

- **IMPLEMENTED** — responsive shell/layout code landed
- **TESTED** — covered by unit contract tests and/or typecheck/build
- **NEEDS_MANUAL_TEST** — visual QA at 320 / 360 / 390 / 430 / 768 / 1024 / 1440
- **BLOCKED** — owned by another track or exclusive file set

## Shared shell

| Surface | Status | Notes |
|---|---|---|
| `IssmAppShell` mobile drawer (all variants) | IMPLEMENTED / TESTED | Off-canvas sidebar, backdrop, Escape, body scroll lock, route close |
| Academic-admin compact mobile top bar | IMPLEMENTED / TESTED | `.issm-mobile-topbar` only under 1024px |
| Desktop collapse toggles | IMPLEMENTED / TESTED | Hidden under 1024px; unchanged at 1025px+ |
| `.issm-table-scroll` / `.issm-stack` / `.issm-touch` | IMPLEMENTED / TESTED | Shared Track C/D contract in `globals.css` |
| Safe-area padding | IMPLEMENTED | Content, top bar, drawer, login |
| `sign-out-button.tsx` | BLOCKED | Track D ownership — not modified |

## Auth + shared gateway

| Route | Status |
|---|---|
| `/` module gateway | IMPLEMENTED / NEEDS_MANUAL_TEST |
| `/unauthorized` | IMPLEMENTED / NEEDS_MANUAL_TEST |
| `/modules/denied` | IMPLEMENTED / NEEDS_MANUAL_TEST |
| `(auth)/login` alias | IMPLEMENTED (redirect) |
| `(auth)/academics/login` | IMPLEMENTED / NEEDS_MANUAL_TEST |
| `(auth)/forgot-password` | IMPLEMENTED / NEEDS_MANUAL_TEST |
| `(auth)/reset-password` | IMPLEMENTED / NEEDS_MANUAL_TEST |

## Student portal

| Route / area | Status |
|---|---|
| Student shell + sidebar links | IMPLEMENTED / TESTED (shell) / NEEDS_MANUAL_TEST |
| Profile | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Assessments | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Results / marks views | IMPLEMENTED / TESTED (cards + table scroll) / NEEDS_MANUAL_TEST |
| Timetable | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Documents / compliance | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Notifications | IMPLEMENTED (shell) / NEEDS_MANUAL_TEST |
| Attendance page layout | IMPLEMENTED page wrappers / BLOCKED components | Page files wrapped with `.issm-table-scroll`. `src/components/attendance/**` untouched (Track A). |

## Faculty + Class Teacher / Coordinator

| Route / area | Status |
|---|---|
| Faculty shell | IMPLEMENTED / TESTED (shell) / NEEDS_MANUAL_TEST |
| Classes list + assignment detail | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Assessments | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Marks | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Timetable | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Documents | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Coordinator enrolments / students / documents / marks reports | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Coordinator attendance page | IMPLEMENTED page wrappers / BLOCKED components | Track A ownership for attendance logic/components |

## Academics Admin

| Route / area | Status |
|---|---|
| Admin shell + dashboards | IMPLEMENTED / TESTED (shell) / NEEDS_MANUAL_TEST |
| Academic setup / masters workspace | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Students + academic detail | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Faculty / team / mappings | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Timetable manager | IMPLEMENTED / TESTED (filters + week grid) / NEEDS_MANUAL_TEST |
| Assessments + filters | IMPLEMENTED / TESTED / NEEDS_MANUAL_TEST |
| Marks entry / list / reports | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Documents / announcements / compliance | IMPLEMENTED / NEEDS_MANUAL_TEST |
| Attendance admin page layout | IMPLEMENTED page wrappers / BLOCKED components | Track A |
| Placement URLs redirected to `/placements/**` | BLOCKED | Track C page bodies; shell only |

## Placements / Super Admin (shell only)

| Surface | Status |
|---|---|
| Shared shell drawer + mobile top bar | IMPLEMENTED / TESTED |
| Placements / Super Admin page bodies | BLOCKED | Track C ownership |

## Manual QA checklist (do not automate browsers in this track)

At 320, 360, 390, 430, 768, 1024, 1440 CSS px:

1. Open Academics / Faculty / Student / Coordinator — menu button visible under 1024, absent permanent top bar for ops chrome at 1025+.
2. Drawer opens/closes via button, backdrop, Escape, and navigation.
3. No page trapped under a 40dvh stacked sidebar.
4. Wide tables scroll inside `.issm-table-scroll` (or use card layouts) without page-level horizontal overflow.
5. Filter rows stack under 1024 via `.issm-stack`.
6. Desktop collapse and Academics logo-only chrome unchanged at 1440.
