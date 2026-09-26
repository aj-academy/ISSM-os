import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanViewPlacementReports,
  canViewPlacementReports,
} from "@/server/authz/placement";

describe("placement reports authorization", () => {
  it("allows Placement Head / GSA / MODULE_ADMIN / Coordinator", () => {
    expect(canViewPlacementReports(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["SUPER_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["MODULE_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(
      canViewPlacementReports([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(
      canViewPlacementReports([], [{ module: "PLACEMENTS", role: "PLACEMENT_COORDINATOR" }]),
    ).toBe(true);
    expect(() => assertCanViewPlacementReports(["MODULE_ADMIN"])).not.toThrow();
    expect(() => assertCanViewPlacementReports(["PLACEMENT_COORDINATOR"])).not.toThrow();
  });

  it("blocks students and unrelated roles", () => {
    expect(canViewPlacementReports(["STUDENT"])).toBe(false);
    expect(canViewPlacementReports(["FACULTY"])).toBe(false);
    expect(canViewPlacementReports(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanViewPlacementReports(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanViewPlacementReports(["FACULTY"])).toThrow(AppError);
  });

  it("does not grant reports from empty roles (module access alone is insufficient)", () => {
    expect(canViewPlacementReports([])).toBe(false);
    expect(
      canViewPlacementReports([], [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
    ).toBe(false);
    expect(() => assertCanViewPlacementReports([])).toThrow(AppError);
  });
});
