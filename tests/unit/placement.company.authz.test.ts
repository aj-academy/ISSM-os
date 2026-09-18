import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementCompanies,
  canManagePlacementCompanies,
} from "@/server/authz/placement";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { companyAuditSnapshot } from "@/types/placement";

describe("placement company authorization", () => {
  it("allows Super Admin to manage Company Master", () => {
    expect(canManagePlacementCompanies(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManagePlacementCompanies(["SUPER_ADMIN"])).not.toThrow();
  });

  it("allows Placement Head and Placement Coordinator", () => {
    expect(canManagePlacementCompanies(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementCompanies(["PLACEMENT_COORDINATOR"])).toBe(true);
  });

  it("denies students", () => {
    expect(canManagePlacementCompanies(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementCompanies(["STUDENT"])).toThrow(AppError);
  });

  it("denies faculty", () => {
    expect(canManagePlacementCompanies(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementCompanies(["FACULTY"])).toThrow(AppError);
  });

  it("denies faculty coordinators", () => {
    expect(canManagePlacementCompanies(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanManagePlacementCompanies(["FACULTY_COORDINATOR"])).toThrow(AppError);
  });

  it("rejects a browser-supplied institution id that does not match the session", () => {
    expect(() =>
      resolveInstitutionId(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ),
    ).toThrow(AppError);
    expect(
      resolveInstitutionId(
        "11111111-1111-4111-8111-111111111111",
        "11111111-1111-4111-8111-111111111111",
      ),
    ).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("keeps contact details and notes out of audit snapshots", () => {
    const snapshot = companyAuditSnapshot({
      company_code: "ACME-01",
      company_name: "Acme",
      status: "ACTIVE",
      industry: "IT",
    });
    expect(snapshot).toEqual({
      company_code: "ACME-01",
      company_name: "Acme",
      status: "ACTIVE",
      industry: "IT",
    });
    expect(snapshot).not.toHaveProperty("internal_notes");
    expect(snapshot).not.toHaveProperty("contact_person_email");
  });
});
