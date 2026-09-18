import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementDrives,
  canManagePlacementDrives,
} from "@/server/authz/placement";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { driveAuditSnapshot } from "@/types/placement";

describe("placement drive authorization", () => {
  it("allows Super Admin to manage Drive Master", () => {
    expect(canManagePlacementDrives(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManagePlacementDrives(["SUPER_ADMIN"])).not.toThrow();
  });

  it("allows Placement Head and Placement Coordinator", () => {
    expect(canManagePlacementDrives(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementDrives(["PLACEMENT_COORDINATOR"])).toBe(true);
  });

  it("denies students", () => {
    expect(canManagePlacementDrives(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementDrives(["STUDENT"])).toThrow(AppError);
  });

  it("denies faculty", () => {
    expect(canManagePlacementDrives(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementDrives(["FACULTY"])).toThrow(AppError);
  });

  it("denies faculty coordinators", () => {
    expect(canManagePlacementDrives(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanManagePlacementDrives(["FACULTY_COORDINATOR"])).toThrow(AppError);
  });

  it("rejects a browser-supplied institution id that does not match the session", () => {
    expect(() =>
      resolveInstitutionId(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ),
    ).toThrow(AppError);
  });

  it("keeps internal notes out of audit snapshots", () => {
    const snapshot = driveAuditSnapshot({
      drive_code: "ACME-D1",
      title: "Campus Drive",
      company_id: "11111111-1111-4111-8111-111111111111",
      status: "DRAFT",
      job_role: "Analyst",
    });
    expect(snapshot).not.toHaveProperty("internal_notes");
    expect(snapshot).not.toHaveProperty("job_description");
  });
});
