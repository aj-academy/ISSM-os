import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const panel = read("src/components/admissions/staff-communication-permissions.tsx");
const page = read("src/app/(protected)/admissions/settings/communication-permissions/page.tsx");
const action = read("src/server/actions/admissions-communication-grants.ts");

describe("staff communication permissions premium UI", () => {
  it("keeps the existing grant action and confirmation contract", () => {
    expect(page).toContain("canManageCommunicationPermissions");
    expect(page).toContain("listStaffCommunicationPermissions");
    expect(page).toContain("StaffCommunicationPermissionsPanel");
    expect(panel).toContain("setStaffCommunicationOverrideAction");
    expect(panel).toContain('name="confirm"');
    expect(panel).toContain('value="yes"');
    expect(panel).toContain("required");
    expect(panel).toContain("write_custom");
    expect(panel).toContain("I confirm this permission change.");
    expect(action).toContain('String(formData.get("confirm") ?? "") === "yes"');
  });

  it("presents compact staff cards, search, more menu, and a permissions drawer", () => {
    expect(panel).toContain("Staff Access");
    expect(panel).toContain("AdmissionsDrawer");
    expect(panel).toContain("Manage Communication Permissions");
    expect(panel).toContain("View Application Access");
    expect(panel).toContain("/admissions/team");
    expect(panel).toContain("Role default");
    expect(panel).toContain("Explicit override");
    expect(panel).not.toMatch(/Explicit overrides replace/);
    expect(panel).not.toMatch(/ISSM \(ISSM\)/);
    expect(panel).not.toContain(">Search</Button>");
  });
});
