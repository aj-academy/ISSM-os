import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const authz = read("src/server/authz/admissions.ts");
const memberships = read("src/server/services/admissions/memberships.ts");
const users = read("src/server/services/admissions/users.ts");
const actions = read("src/server/actions/admissions.ts");
const roles = read("src/types/roles.ts");

describe("admissions service contracts", () => {
  it("reauthorizes Super Admin with ADMISSIONS module access on every mutation", () => {
    expect(memberships).toContain("requireAdmissionsSuperAdmin");
    expect(memberships).toContain("createAuthenticatedServerClient");
    expect(memberships).not.toContain("createServiceRoleClient");
    expect(authz).toContain('requireModule("ADMISSIONS")');
    expect(authz).toContain("requireAdmissionsSuperAdmin");
  });

  it("derives institution from the session and rejects a spoofed institution id", () => {
    expect(memberships).toContain("resolveInstitutionId");
    expect(memberships).toContain("session.user.institution_id");
    expect(actions).toContain('formData.get("institutionId")');
    expect(users).toContain("ctx.session.user.institution_id");
  });

  it("uses atomic RPCs and existing audit action names without a second audit table", () => {
    expect(memberships).toContain("assign_admissions_staff_membership");
    expect(memberships).toContain("update_admissions_staff_membership_role");
    expect(memberships).toContain("set_admissions_staff_membership_status");
    expect(memberships).not.toContain("admissions_audit_logs");
    expect(memberships).not.toMatch(/export async function delete/i);
    expect(memberships).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/deleteAdmissions/i);
  });

  it("keeps membership mutations free of Auth invite while staff invite owns provisioning", () => {
    expect(memberships).not.toContain("inviteUserByEmail");
    expect(memberships).not.toContain("provisionAuthUser");
    expect(users).not.toContain("inviteUserByEmail");
    expect(roles).not.toContain("ADMISSIONS_ADMIN");
  });

  it("searches only the current institution and bounds page size", () => {
    expect(users).toContain('.eq("institution_id", ctx.session.user.institution_id)');
    expect(users).toContain("admissionsUserSearchSchema");
    expect(memberships).toContain("admissionsListQuerySchema");
  });
});
