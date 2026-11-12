# Smart login — current-state discovery

**Worktree:** `E:\ISSM-smart-role-login`  
**Branch:** `feature/smart-role-login-routing`  
**Baseline:** `origin/main` including PR #311 (`9ced022`)

## Classification legend

| Status | Meaning |
|---|---|
| IMPLEMENTED | Live, authoritative behavior |
| PARTIAL | Exists for some modules/roles only |
| PLACEHOLDER | UI or stub without full enforcement |
| MISSING | Not present |

## Authentication surface

| Area | Status | Notes |
|---|---|---|
| Supabase Auth email/password | IMPLEMENTED | `loginAction` → `signInWithPassword` |
| Session cookies / refresh | IMPLEMENTED | `proxy.ts` + middleware client |
| Protected layouts | IMPLEMENTED | `(protected)/layout.tsx`, route guards |
| Unified `/login` (email+password) | IMPLEMENTED | Smart landing resolver (this feature) |
| Module login pages | IMPLEMENTED | Same form; module is entry preference only |
| Role dropdown on login | REMOVED | Was UX-only; never an authorization decision |
| Module gateway `/` | IMPLEMENTED | Multi-module chooser when signed in |
| Global Super Admin login | IMPLEMENTED | `/super-admin/login` |
| Vendor portal login | IMPLEMENTED | Separate path; unchanged |
| Invitation / password setup | IMPLEMENTED | Existing invite + reset flows preserved |
| Preferred landing module persistence | MISSING | No durable preference table; multi-module → `/` |
| Access-pending page | IMPLEMENTED | `/access-pending` for authenticated users with no grants |

## Authorization persistence

| Store | Purpose | Status |
|---|---|---|
| `users` | Identity + ACTIVE/DISABLED | IMPLEMENTED |
| `user_roles` | Platform roles (GSA, legacy SUPER_ADMIN, operational) | IMPLEMENTED |
| `user_module_access` | May enter Academics / Admissions / Placements | IMPLEMENTED |
| `user_module_roles` | Per-module privilege (MODULE_ADMIN, PLACEMENT_COORDINATOR, …) | IMPLEMENTED |
| `admissions_staff_memberships` | Admissions operational roles | IMPLEMENTED |
| `faculty_profiles` | Faculty profile / academic access helpers | IMPLEMENTED (post-login gates) |
| `user_campus_access` | Campus scope | IMPLEMENTED (runtime selectors; not inventing defaults) |

## Authority model (verified)

| Actor | Can assign module administrators? | Can assign subordinate module users? |
|---|---|---|
| Global Super Admin | Yes — platform access / invite flows | Yes — via platform governance |
| Module Admin | No elevation above self | PARTIAL — Admissions staff invite, Placement team, Academics staff invite where existing services allow |
| Module staff / Faculty | No | No |

Subordinate delegation gaps are **reported, not redesigned** by this feature.

## How dashboards were selected (before)

1. User opened a module login page.
2. User picked a **requested role** from a dropdown.
3. Server verified module access + that the requested role was held.
4. Redirect to `workspaceForModuleRole(module, role)`.

**Root cause of role selection:** login UX required the user to declare which workspace they wanted, even though grants already existed in the database.

## How dashboards are selected (after)

1. User submits email + password only (`/login` or module login).
2. Server authenticates, loads ACTIVE user, resolves live grants.
3. `resolvePostLoginLanding` applies deterministic cases (GSA → SA dash; one module → role workspace; multi → `/`; none → `/access-pending`; deep links when authorized).
4. Browser-submitted `requestedRole` is ignored if present.

## Revocation

| Action | Effect |
|---|---|
| Disable user (`users.status`) | Login fails after Auth; protected routes deny |
| Revoke `user_module_access` | Module entry denied; smart login omits module |
| Revoke `user_module_roles` / memberships | Role workspace no longer selected; finer route guards still enforce |

## Non-goals preserved

- No parallel authorization database
- No new permissions or silent elevation
- No Production writes / migrations in this change
- HR / payroll / biometric work excluded
