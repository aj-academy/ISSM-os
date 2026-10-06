import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/eligibility.ts");
const actions = read("src/server/actions/placement.ts");
const workspace = read("src/components/placement/eligibility-workspace.tsx");
const form = read("src/components/placement/eligibility-form.tsx");
const page = read("src/app/(protected)/academics/admin/placement/drives/[driveId]/eligibility/page.tsx");
const placementsEligibilityPage = read(
  "src/app/(protected)/placements/drives/[driveId]/eligibility/page.tsx",
);
const driveNav = read("src/lib/placement/drive-workspace-nav.ts");
const studentDashboard = read("src/app/(protected)/student/page.tsx");
const facultyDashboard = read("src/app/(protected)/faculty/page.tsx");

describe("placement eligibility service contracts", () => {
  it("authenticates Super Admin and uses the session-scoped client", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementEligibility");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(page).toContain('guardRoleRoute(["SUPER_ADMIN"])');
  });

  it("scopes reads and writes to the session institution and rejects spoofed drive ids", () => {
    expect(service).toContain("session.user.institution_id");
    expect(service).toContain('.eq("institution_id", institutionId)');
    expect(service).toContain("assertDriveId");
    expect(service).not.toContain("requestedInstitutionId");
  });

  it("versions rules through an atomic RPC and keeps snapshot generation on its RPC", () => {
    expect(service).toContain('rpc("create_placement_eligibility_rule_version"');
    expect(service).toContain('rpc("generate_placement_eligibility_snapshot"');
    expect(service).not.toContain("writeAuditLog");
    expect(service).not.toMatch(/\.insert\(/);
    expect(service).not.toMatch(/\.update\(/);
    expect(service).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/deletePlacementEligibility/i);
    expect(actions).not.toContain("rule_version");
    expect(actions).not.toContain("actor_user_id");
  });

  it("does not expose a client-submitted eligible flag or academic inventions", () => {
    expect(actions).not.toContain("eligible");
    expect(form).not.toMatch(/name=["']cgpa["']/i);
    expect(form).not.toMatch(/name=["']backlog/i);
    expect(form).not.toMatch(/name=["']attendance["']/i);
    expect(form).not.toContain("CGPA and backlogs are not available here.");
    expect(form).not.toContain("Leave all unchecked for no restriction");
    expect(workspace).not.toContain("Invite students");
    expect(workspace).toContain("Find Students");
    expect(workspace).toContain(
      "No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive.",
    );
  });

  it("uses server-side result pagination, search, and eligible filters", () => {
    expect(service).toContain("listPlacementEligibilityResults");
    expect(service).toContain("eligibilityResultOffset");
    expect(service).toContain('query.filter === "ELIGIBLE"');
    expect(service).toContain("journeyIdentityIdsMatchingSearch");
    expect(page).toContain("parseEligibilityResultQuery");
    expect(service).toContain("range(");
  });

  it("integrates eligibility into the Placement drive workspace", () => {
    const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminLayout).toContain("DashboardShell");
    expect(placementsEligibilityPage).toContain("DriveWorkspaceChrome");
    expect(placementsEligibilityPage).toContain('activeTab="eligibility"');
    expect(driveNav).toContain("eligibility");
    expect(driveNav).toContain("Eligibility");
    expect(studentDashboard).not.toContain("placement_eligibility_snapshots");
    expect(facultyDashboard).not.toContain("placement_eligibility_snapshots");
  });
});
