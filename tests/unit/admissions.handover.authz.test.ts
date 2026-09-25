import { describe, expect, it } from "vitest";
import {
  assertCanManageAdmissionsConfirmations,
  assertCanManageAdmissionsSetup,
  canManageAdmissionsConfirmations,
  canManageAdmissionsSetup,
} from "@/lib/admissions/access";
import { AppError } from "@/lib/errors/app-error";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions student handover authz", () => {
  it("reuses confirmation managers for handover execution", () => {
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "ADMISSIONS_ADMIN"),
    ).toBe(true);
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "COUNSELLOR"),
    ).toBe(false);
    expect(() => assertCanManageAdmissionsConfirmations(false)).toThrow(AppError);

    const handover = read("src/server/services/admissions/student-handover.ts");
    expect(handover).toContain("requireAdmissionsConfirmationManager");
    expect(handover).toContain("handoverConfirmedAdmission");
  });

  it("requires setup managers for academic mapping writes", () => {
    expect(
      canManageAdmissionsSetup(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canManageAdmissionsSetup(["STUDENT"], true, [], "COUNSELLOR"),
    ).toBe(false);
    expect(() => assertCanManageAdmissionsSetup(false)).toThrow(AppError);

    const mapping = read("src/server/services/admissions/academic-handover-mapping.ts");
    expect(mapping).toContain("requireAdmissionsSetupManager");
    expect(mapping).toContain("upsertOfferingAcademicMapping");
  });
});
