# Academics single-login multi-campus access — 2026-12-08

Developer: NIKHILESH  
Branch: `fix/nikhilesh-academics-workflow-stabilization`  
Workspace: `E:\ISSM-NIKHILESH-ACADEMICS`

## Prior leftover (not deleted)

- Folder: `E:\ISSM-NIKHILESH-ACADEMICS-multi-campus`
- Branch: `feat/nikhilesh-single-login-multi-campus`

## Implementation

- Migration: `supabase/migrations/20261210110000_user_campus_multi_membership.sql`
  - Version `20261210110000` avoids colliding with `20261208180000_admissions_manager_portfolio_parity.sql`
  - Multiple ACTIVE `user_campus_access` rows per user (unique per user+campus)
  - Membership auth via `current_app_user_has_campus_access`
  - `grant_user_campus_access` adds; `revoke_user_campus_access` removes (keeps ≥1)
  - Admissions/Placements non-GSA still refuse extra campuses (`CAMPUS_MISMATCH`)
  - Correlated same-campus `user_role_scopes_academic_admin_campus` policy (`USING` + `WITH CHECK`), effective-window expiry enforcement, faculty mapping campus/data-class hardening, and SoftDesk cache epoch/scope isolation
- App: multi-campus staff reuse campus selector cookie; single-campus unchanged
- GSA: multi-select campus membership sync on Module Admins

## QA

Project: `wfjfqrhrvfxhtehipnwv`  
Migration prepared — apply via authorized ChatGPT/Supabase path.  
Production (`ulfpefapjpglqrqbmgxp`): not modified.

## Final report fields

See chat FINAL REPORT after commit.
