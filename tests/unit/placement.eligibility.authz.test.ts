import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementEligibility,
  canManagePlacementEligibility,
} from "@/server/authz/placement";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { eligibilityRuleAuditSnapshot } from "@/types/placement";

describe("placement eligibility authorization", () => {
  it("allows Super Admin to manage eligibility", () => {
    expect(canManagePlacementEligibility(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManagePlacementEligibility(["SUPER_ADMIN"])).not.toThrow();
  });

  it("allows Placement Head and Placement Coordinator", () => {
    expect(canManagePlacementEligibility(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementEligibility(["PLACEMENT_COORDINATOR"])).toBe(true);
  });

  it("denies students", () => {
    expect(canManagePlacementEligibility(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementEligibility(["STUDENT"])).toThrow(AppError);
  });

  it("denies faculty", () => {
    expect(canManagePlacementEligibility(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementEligibility(["FACULTY"])).toThrow(AppError);
  });

  it("denies faculty coordinators", () => {
    expect(canManagePlacementEligibility(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanManagePlacementEligibility(["FACULTY_COORDINATOR"])).toThrow(AppError);
  });

  it("rejects a browser-supplied institution id that does not match the session", () => {
    expect(() =>
      resolveInstitutionId(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ),
    ).toThrow(AppError);
  });

  it("keeps student PII out of rule audit snapshots", () => {
    const snapshot = eligibilityRuleAuditSnapshot({
      drive_id: "11111111-1111-4111-8111-111111111111",
      rule_version: 1,
      programme_ids: ["22222222-2222-4222-8222-222222222222"],
      batch_ids: [],
      semester_ids: [],
      section_ids: [],
      specialization_ids: [],
    });
    expect(snapshot).not.toHaveProperty("register_number");
    expect(snapshot).not.toHaveProperty("full_name");
    expect(snapshot).not.toHaveProperty("official_email");
  });
});
