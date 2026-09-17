import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916200000_admissions_access_foundation.sql";
const migration = read(migrationPath);
const phase2 = read("supabase/migrations/20260912100000_phase02_foundation.sql");
const gateway = read("supabase/migrations/20260915160000_phase08c_module_gateway.sql");
const people = read("supabase/migrations/20260912180000_student_faculty_management.sql");
const roles = read("src/types/roles.ts");
const provision = read("src/server/services/user-provisioning/provision.ts");
const latestPlacement = read("supabase/migrations/20260916150000_placement_drive_attendance.sql");

describe("admissions access foundation migration", () => {
  it("is a new additive file and does not rewrite older migrations", () => {
    expect(migration).toContain("create table public.admissions_staff_memberships");
    expect(phase2).not.toContain("admissions_staff_memberships");
    expect(gateway).not.toContain("admissions_staff_memberships");
    expect(people).not.toContain("admissions_staff_memberships");
    expect(latestPlacement).not.toContain("admissions_staff_memberships");
    expect(migration).toContain("Does not modify historical migrations");
  });

  it("does not alter users, student_profiles, roles, or handle_new_auth_user", () => {
    expect(migration).not.toMatch(/alter table public\.users/i);
    expect(migration).not.toMatch(/alter table public\.student_profiles/i);
    expect(migration).not.toMatch(/alter table public\.roles/i);
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(migration).not.toMatch(/create or replace function public\.handle_new_auth_user/i);
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(roles).not.toContain("ADMISSIONS_ADMIN");
    expect(roles).not.toContain("COUNSELLOR");
  });

  it("enforces one membership per user per institution and forbids hard delete grants", () => {
    expect(migration).toContain("admissions_staff_memberships_institution_user_uidx");
    expect(migration).toContain("(institution_id, user_id)");
    expect(migration).toContain("references public.users (id)");
    expect(migration).toContain("references public.institutions (id)");
    expect(migration).not.toMatch(/grant delete on table public\.admissions_staff_memberships/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.admissions_staff_memberships[\s\S]*for delete/i,
    );
    expect(migration).toContain("status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')");
  });

  it("validates institution on the membership row without altering public.users", () => {
    expect(migration).toContain("admissions_staff_memberships_assert_same_institution");
    expect(migration).toContain("ADMISSIONS_INSTITUTION");
    expect(migration).toContain("security definer");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("revoke all on function public.admissions_staff_memberships_assert_same_institution()");
  });

  it("enables forced RLS without USING (true) or anonymous access", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_admissions_super_admin()");
    expect(migration).toContain("user_id = auth.uid()");
    expect(migration).toContain("revoke all on table public.admissions_staff_memberships from public, anon, authenticated");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.admissions_staff_memberships[\s\S]*using\s*\(\s*true\s*\)/i,
    );
    expect(migration).not.toContain("to anon");
  });

  it("grants ADMISSIONS only to existing active Super Admins and does not grant PLACEMENTS", () => {
    expect(migration).toContain("select u.institution_id, u.id, 'ADMISSIONS', 'ACTIVE'");
    expect(migration).toContain("r.code = 'SUPER_ADMIN'");
    expect(migration).toContain("ur.status = 'ACTIVE'");
    expect(migration).toContain("where u.status = 'ACTIVE'");
    expect(migration).toContain("on conflict (user_id, module) do update");
    expect(migration).toContain("set status = 'ACTIVE'");
    expect(migration).not.toContain("select u.institution_id, u.id, 'PLACEMENTS'");
    expect(migration).not.toMatch(/insert into public\.user_module_access[\s\S]*'PLACEMENTS'/);
    expect(gateway).not.toContain("select u.institution_id, u.id, 'ADMISSIONS'");
    expect(provision).not.toContain('module: "ADMISSIONS"');
    expect(provision).toContain('module: "ACADEMICS"');
  });

  it("keeps the Super Admin ADMISSIONS backfill idempotent and exclusive", () => {
    const grantBlock = migration.slice(
      migration.indexOf("insert into public.user_module_access"),
      migration.indexOf("-- Atomic membership"),
    );
    expect(grantBlock).toContain("'ADMISSIONS'");
    expect(grantBlock).toContain("r.code = 'SUPER_ADMIN'");
    expect(grantBlock).toContain("ur.status = 'ACTIVE'");
    expect(grantBlock).toContain("u.status = 'ACTIVE'");
    expect(grantBlock).toContain("on conflict (user_id, module) do update");
    expect(grantBlock).not.toContain("'PLACEMENTS'");
    expect(grantBlock).not.toContain("'ACADEMICS'");
    expect(grantBlock).not.toContain("FACULTY");
    expect(grantBlock).not.toContain("STUDENT");
  });

  it("keeps membership and ADMISSIONS module changes atomic and never touches other modules", () => {
    expect(migration).toContain("assign_admissions_staff_membership");
    expect(migration).toContain("update_admissions_staff_membership_role");
    expect(migration).toContain("set_admissions_staff_membership_status");
    expect(migration).toContain("admissions_ensure_module_access");
    expect(migration).toContain("admissions_revoke_module_access");
    expect(migration).toContain("and module = 'ADMISSIONS'");
    expect(migration).toContain("admissions_target_user_is_super_admin");
    expect(migration).toContain("ADMISSIONS_STAFF_ASSIGNED");
    expect(migration).toContain("ADMISSIONS_MODULE_ACCESS_GRANTED");
    expect(migration).toContain("ADMISSIONS_MODULE_ACCESS_REVOKED");
    expect(migration).not.toContain("module = 'ACADEMICS'");
    expect(migration).not.toContain("module = 'PLACEMENTS'");
  });
});
