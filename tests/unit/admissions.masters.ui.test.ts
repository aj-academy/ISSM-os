import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");
const workspace = read("src/components/admissions/setup-workspace.tsx");
const masters = read("src/server/services/admissions/masters.ts");
const actions = read("src/server/actions/admissions-masters.ts");
const authz = read("src/server/authz/admissions.ts");
const placementsDash = read("src/app/(protected)/placements/dashboard/page.tsx");
const academicWrite = read("src/server/services/academic-masters/write.ts");

describe("admissions masters UI and services", () => {
  it("protects Setup with the setup-manager guard and denies hard deletes", () => {
    expect(settingsPage).toContain("guardAdmissionsSetupRoute");
    expect(settingsPage).toContain("AdmissionsSetupWorkspace");
    expect(authz).toContain("requireAdmissionsSetupManager");
    expect(authz).toContain("guardAdmissionsSetupRoute");
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(workspace).toContain("window.confirm");
    expect(workspace).toContain("Admission Cycles");
    expect(workspace).toContain("Intakes");
    expect(workspace).toContain("Program Offerings");
    expect(workspace).toContain("Canonical programme");
    expect(workspace).toContain("Seat capacity");
    expect(workspace).toContain("Waitlist capacity");
    expect(workspace).not.toMatch(/payment|refund|receipt|finance|group discussion|\bGD\b/i);
  });

  it("uses authenticated session institution and never trusts client institution or service-role writes", () => {
    expect(masters).toContain("requireAdmissionsSetupManager");
    expect(masters).toContain("resolveInstitutionId");
    expect(masters).toContain('from("admission_cycles")');
    expect(masters).toContain('from("admission_intakes")');
    expect(masters).toContain('from("admission_program_offerings")');
    expect(masters).toContain('from("programmes")');
    expect(masters).toContain("createAuthenticatedServerClient");
    expect(masters).not.toContain("createServiceRoleClient");
    expect(masters).toContain("ADMISSION_CYCLE_CREATED");
    expect(masters).toContain("ADMISSION_INTAKE_STATUS_CHANGED");
    expect(masters).toContain("ADMISSION_PROGRAM_OFFERING_STATUS_CHANGED");
    expect(actions).toContain('const SETTINGS_PATH = "/admissions/settings"');
    expect(actions).toContain("revalidatePath(SETTINGS_PATH)");
    expect(actions).toContain("toSafeClientError");
  });

  it("does not modify Academics or Placements business logic files", () => {
    expect(academicWrite).toContain("MASTER_CREATED");
    expect(placementsDash).toContain('guardModuleRoute("PLACEMENTS")');
    expect(masters).not.toContain("placement_companies");
    expect(masters).not.toContain("createProgramme");
  });
});
