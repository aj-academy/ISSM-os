import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  isAdmissionsStaffRole,
} from "@/types/admissions";
import { admissionsRoleAssignSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const phase1Path = "supabase/migrations/20260916200000_admissions_access_foundation.sql";
const correctionPath = "supabase/migrations/20260918200000_admissions_remove_finance_officer.sql";
const phase1 = read(phase1Path);
const correction = read(correctionPath);
const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
const workspace = read("src/components/admissions/team-workspace.tsx");
const types = read("src/types/admissions.ts");
const placementsSelection = read("src/types/placement.ts");
const roles = read("src/types/roles.ts");

const APPROVED_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
  "APPLICATION_REVIEWER",
  "SELECTION_COORDINATOR",
  "PANEL_MEMBER",
  "MARKETING_USER",
  "VENDOR_USER",
  "ADMISSIONS_AUDITOR",
] as const;

describe("admissions Phase 2A finance-role scope correction", () => {
  it("removes FINANCE_OFFICER from the effective TypeScript Admissions roles and labels", () => {
    expect(ADMISSIONS_STAFF_ROLES).not.toContain("FINANCE_OFFICER");
    expect(ADMISSIONS_STAFF_ROLES).toEqual([...APPROVED_ROLES]);
    expect(types).not.toContain("FINANCE_OFFICER");
    expect(types).not.toContain("Finance Officer");
    expect(Object.keys(ADMISSIONS_STAFF_ROLE_LABELS)).not.toContain("FINANCE_OFFICER");
    expect(isAdmissionsStaffRole("FINANCE_OFFICER")).toBe(false);
    expect(
      admissionsRoleAssignSchema.safeParse({
        userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        roleCode: "FINANCE_OFFICER",
      }).success,
    ).toBe(false);
  });

  it("keeps PANEL_MEMBER supported and labeled Interview Panel Member for Team Access", () => {
    expect(ADMISSIONS_STAFF_ROLES).toContain("PANEL_MEMBER");
    expect(ADMISSIONS_STAFF_ROLE_LABELS.PANEL_MEMBER).toBe("Interview Panel Member");
    expect(isAdmissionsStaffRole("PANEL_MEMBER")).toBe(true);
    expect(workspace).toContain("ADMISSIONS_STAFF_ROLES");
    expect(workspace).toContain("ADMISSIONS_STAFF_ROLE_LABELS");
    expect(workspace).not.toContain("Finance Officer");
    expect(workspace).not.toContain("FINANCE_OFFICER");
    expect(types).toContain('PANEL_MEMBER: "Interview Panel Member"');
  });

  it("adds an additive correction migration without editing the Phase 1 historical migration", () => {
    expect(correctionPath).toContain("admissions_remove_finance_officer");
    expect(correction).toContain("Does not edit 20260916200000_admissions_access_foundation.sql");
    expect(phase1).toContain("'FINANCE_OFFICER'");
    expect(phase1).toContain("admissions_staff_memberships_role_check");
    expect(phase1Path).toBe("supabase/migrations/20260916200000_admissions_access_foundation.sql");
    expect(correctionPath > phase1Path).toBe(true);
  });

  it("fails safely when FINANCE_OFFICER rows exist and never deletes or remaps them", () => {
    expect(correction).toContain("role_code = 'FINANCE_OFFICER'");
    expect(correction).toContain("existing FINANCE_OFFICER membership row(s) require human review");
    expect(correction).toContain("Do not delete or remap automatically");
    expect(correction).not.toMatch(/delete from public\.admissions_staff_memberships/i);
    expect(correction).not.toMatch(
      /update public\.admissions_staff_memberships[\s\S]*FINANCE_OFFICER[\s\S]*set role_code/i,
    );
    expect(correction).not.toMatch(/set role_code\s*=\s*'COUNSELLOR'/i);
  });

  it("replaces the role check constraint and RPC allow-lists without FINANCE_OFFICER", () => {
    expect(correction).toContain("drop constraint admissions_staff_memberships_role_check");
    expect(correction).toContain("add constraint admissions_staff_memberships_role_check check");
    expect(correction).toContain("create or replace function public.assign_admissions_staff_membership");
    expect(correction).toContain("create or replace function public.update_admissions_staff_membership_role");

    const constraintBlock = correction.slice(
      correction.indexOf("add constraint admissions_staff_memberships_role_check"),
      correction.indexOf("create or replace function public.assign_admissions_staff_membership"),
    );
    expect(constraintBlock).not.toContain("FINANCE_OFFICER");
    for (const role of APPROVED_ROLES) {
      expect(constraintBlock).toContain(`'${role}'`);
    }

    const assignBlock = correction.slice(
      correction.indexOf("create or replace function public.assign_admissions_staff_membership"),
      correction.indexOf("create or replace function public.update_admissions_staff_membership_role"),
    );
    const updateBlock = correction.slice(
      correction.indexOf("create or replace function public.update_admissions_staff_membership_role"),
    );
    expect(assignBlock).not.toContain("FINANCE_OFFICER");
    expect(updateBlock).not.toContain("FINANCE_OFFICER");
    for (const role of APPROVED_ROLES) {
      expect(assignBlock).toContain(`'${role}'`);
      expect(updateBlock).toContain(`'${role}'`);
    }
  });

  it("preserves RPC security properties and refuses unexpected Phase 1 contract drift", () => {
    expect(correction).toContain("security definer");
    expect(correction).toContain("set search_path = public");
    expect(correction).toContain("is_admissions_super_admin()");
    expect(correction).toContain("current_app_user_institution_id()");
    expect(correction).toContain("admissions_staff_write_required_audit");
    expect(correction).toContain(
      "revoke all on function public.assign_admissions_staff_membership(uuid, text) from public, anon",
    );
    expect(correction).toContain(
      "grant execute on function public.assign_admissions_staff_membership(uuid, text) to authenticated",
    );
    expect(correction).toContain(
      "revoke all on function public.update_admissions_staff_membership_role(uuid, text) from public, anon",
    );
    expect(correction).toContain(
      "grant execute on function public.update_admissions_staff_membership_role(uuid, text) to authenticated",
    );
    expect(correction).toContain("expected check constraint admissions_staff_memberships_role_check is missing");
    expect(correction).toContain("assign_admissions_staff_membership(uuid, text) is missing");
    expect(correction).toContain("update_admissions_staff_membership_role(uuid, text) is missing");
  });

  it("removes payment wording from the Admissions dashboard and does not introduce GD", () => {
    expect(dashboard).toContain(
      "Lead management, applications, documents and selection workflows will be introduced through the upcoming Admissions phases.",
    );
    expect(dashboard).not.toMatch(/payment|fee|receipt|refund|finance|reconciliation/i);
    expect(correction).not.toMatch(/group discussion|\bGD\b|GROUP_DISCUSSION/i);
    expect(types).not.toMatch(/group discussion|\bGD\b|GROUP_DISCUSSION/i);
    expect(dashboard).not.toMatch(/group discussion|\bGD\b/i);
  });

  it("does not modify Academics, Placements, or global roles as part of this correction", () => {
    expect(correction).not.toMatch(/alter table public\.roles/i);
    expect(correction).not.toMatch(/alter table public\.users/i);
    expect(correction).not.toMatch(/alter table public\.student_profiles/i);
    expect(correction).not.toContain("placement_");
    expect(correction).not.toContain("academic_");
    expect(roles).not.toContain("FINANCE_OFFICER");
    expect(roles).not.toContain("PANEL_MEMBER");
    expect(placementsSelection).toContain("GROUP_DISCUSSION");
  });
});
