import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/companies.ts");
const actions = read("src/server/actions/placement.ts");
const workspace = read("src/components/placement/company-workspace.tsx");
const page = read("src/app/(protected)/academics/admin/placement/companies/page.tsx");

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

  it("keeps company list and empty-address writes working when company_address is absent", () => {
    expect(service).toContain("function isMissingCompanyAddressColumn");
    expect(service).toContain("COMPANY_COLUMNS_WITHOUT_ADDRESS");
    expect(service).toContain("!data.companyAddress");
    expect(service).toContain(
      "Company address cannot be saved until the placement company address update is applied. Other company details were not changed.",
    );
  });

  it("lists edit fields so address, contact, and notes survive list-to-edit", () => {
    expect(service).toContain(
      "id, institution_id, company_code, company_name, industry, website, company_address, contact_person_name, contact_person_role, contact_person_email, contact_person_mobile, internal_notes, status, created_at, updated_at",
    );
    expect(service).toContain("company_address: data.companyAddress");
    expect(workspace).toContain("companyAddress: String(row.company_address ?? \"\")");
    expect(workspace).toContain("contactPersonName: String(row.contact_person_name ?? \"\")");
    expect(workspace).toContain("contactPersonRole: String(row.contact_person_role ?? \"\")");
    expect(workspace).toContain("internalNotes: String(row.internal_notes ?? \"\")");
  });
});
