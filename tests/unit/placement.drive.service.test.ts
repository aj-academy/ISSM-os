import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/drives.ts");
const actions = read("src/server/actions/placement.ts");
const workspace = read("src/components/placement/drive-workspace.tsx");
const form = read("src/components/placement/drive-form.tsx");
const page = read("src/app/(protected)/academics/admin/placement/drives/page.tsx");
const nav = read("src/lib/navigation/module-links.ts");
const academicsNav = read("src/lib/navigation/academics-admin-links.ts");

describe("placement drive service contracts", () => {
  it("authenticates Super Admin and uses the session-scoped client", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementDrives");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("derives institution from the session and rejects a spoofed institution id", () => {
    expect(service).toContain("resolveInstitutionId");
    expect(service).toContain("session.user.institution_id");
    expect(actions).toContain('formData.get("institutionId")');
  });

  it("writes draft audit through writeAuditLog and lifecycle audit through the RPC", () => {
    expect(service).toContain("writeAuditLog");
    expect(service).toContain("PLACEMENT_DRIVE_CREATED");
    expect(service).toContain("PLACEMENT_DRIVE_UPDATED");
    expect(service).toContain('rpc("transition_placement_drive"');
    expect(service).not.toContain("PLACEMENT_DRIVE_OPENED");
    expect(service).not.toContain("placement_audit_logs");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("does not expose a hard-delete workflow", () => {
    expect(service).not.toMatch(/export async function delete/i);
    expect(service).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/deletePlacementDrive/i);
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(page).toContain('guardRoleRoute(["SUPER_ADMIN"])');
  });

  it("requires an active same-institution company when creating a drive", () => {
    expect(service).toContain("loadActiveCompany");
    expect(service).toContain('.eq("status", "ACTIVE")');
    expect(service).toContain("You cannot use a company from another institution.");
    expect(service).toContain("Select an active company.");
  });

  it("rejects OPEN when the company is no longer ACTIVE", () => {
    expect(service).toContain("requireOpenSchedule: true");
    expect(service).toContain("if (input.requireOpenSchedule)");
    expect(service).toContain("await loadActiveCompany(supabase, session.user.institution_id, current.company_id)");
    expect(service).toContain('if (data.status !== "ACTIVE")');
  });

  it("maps unique-constraint races to a safe conflict error", () => {
    expect(service).toContain("23505");
    expect(service).toContain("A drive with this code already exists.");
  });

  it("uses conditional draft/open updates and an expected-status RPC for lifecycle transitions", () => {
    expect(service).toContain('.in("status", ["DRAFT", "OPEN"])');
    expect(service).toContain("p_expected_status");
    expect(service).toContain("This drive was changed by another action. Refresh and try again.");
    expect(service).toContain("PLACEMENT_DRIVE_CONFLICT");
  });

  it("creates new requirements as OPEN without marking them IN_PROGRESS", () => {
    expect(service).toContain('update({ status: "OPEN", updated_by: session.user.id })');
    expect(service).toContain('.eq("status", "DRAFT")');
    expect(service).toContain('if (!row || row.status !== "OPEN")');
    expect(service).not.toMatch(/createPlacementDrive[\s\S]{0,1200}status:\s*"IN_PROGRESS"/);
    expect(actions).toContain("Requirement created and opened.");
    expect(actions).not.toContain("Drive created as a draft.");
    expect(workspace).toContain('label="Open"');
    expect(workspace).toContain('status === "DRAFT"');
  });

  it("does not send notifications or invite students", () => {
    expect(service).not.toContain("enqueueNotification");
    expect(service).not.toContain("notify");
    expect(form).not.toContain("cgpa");
    expect(form).not.toContain("backlog");
    expect(workspace).not.toContain("Invite students");
  });

  it("maps a missing snapshot and a zero-evaluated generation to distinct OPEN errors", () => {
    expect(service).toContain("PLACEMENT_DRIVE_ELIGIBILITY_EMPTY");
    expect(service).toContain("PLACEMENT_DRIVE_ELIGIBILITY");
    expect(service).toContain("Generate the eligibility snapshot before opening this placement drive.");
    expect(service).toContain(
      "Add a qualification candidate or a manual candidate before opening this drive.",
    );
    expect(service.indexOf("PLACEMENT_DRIVE_ELIGIBILITY_EMPTY")).toBeLessThan(
      service.indexOf('message.includes("PLACEMENT_DRIVE_ELIGIBILITY"))'),
    );
  });

  it("exposes explicit lifecycle actions instead of a status dropdown", () => {
    expect(workspace).toContain('label="Open"');
    expect(workspace).toContain('label="Close registration"');
    expect(workspace).toContain('label="Start"');
    expect(workspace).toContain('label="Complete"');
    expect(workspace).toContain("Confirm cancel");
    expect(form).not.toContain('name="status"');
    expect(nav).toContain('label: "Placement Drives"');
    expect(nav).toContain("PLACEMENTS_DRIVES");
    expect(academicsNav).not.toContain('label: "Placement Drives"');
    expect(academicsNav).not.toContain('label: "Drives"');
    expect(workspace).toContain("ACADEMICS_PLACEMENT_DRIVES");
    expect(workspace).toContain("basePath");
  });

  it("disambiguates the drive→company PostgREST embed via company_id FK", () => {
    expect(service).toContain(
      "placement_companies!placement_drives_company_id_fkey(company_code, company_name)",
    );
    expect(service).not.toContain("placement_companies(company_code, company_name)");
  });
});
