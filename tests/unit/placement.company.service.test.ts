import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/companies.ts");
const actions = read("src/server/actions/placement.ts");
const workspace = read("src/components/placement/company-workspace.tsx");
const page = read("src/app/(protected)/academics-admin/placement/companies/page.tsx");

describe("placement company service contracts", () => {
  it("authenticates Super Admin and uses the session-scoped client", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementCompanies");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("derives institution from the session and rejects a spoofed institution id", () => {
    expect(service).toContain("resolveInstitutionId");
    expect(service).toContain("session.user.institution_id");
    expect(actions).toContain('formData.get("institutionId")');
  });

  it("writes existing audit actions without a second audit table", () => {
    expect(service).toContain("writeAuditLog");
    expect(service).toContain("PLACEMENT_COMPANY_CREATED");
    expect(service).toContain("PLACEMENT_COMPANY_UPDATED");
    expect(service).toContain("PLACEMENT_COMPANY_STATUS_CHANGED");
    expect(service).toContain("companyAuditSnapshot");
    expect(service).not.toContain("placement_audit_logs");
  });

  it("does not expose a hard-delete workflow", () => {
    expect(service).not.toMatch(/export async function delete/i);
    expect(service).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/deletePlacementCompany/i);
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(page).toContain('guardRoleRoute(["SUPER_ADMIN"])');
  });

  it("maps unique-constraint races to a safe conflict error", () => {
    expect(service).toContain("23505");
    expect(service).toContain("A company with this code or name already exists.");
  });
});
