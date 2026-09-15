import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManageAcademicMasters,
  assertCanReadAcademicMasters,
  canManageAcademicMasters,
} from "@/server/authz/academic-masters";

describe("academic master authorization", () => {
  it("MASTER-01 Super Admin can manage masters", () => {
    expect(canManageAcademicMasters(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManageAcademicMasters(["SUPER_ADMIN"])).not.toThrow();
  });

  it("MASTER-03 Student cannot create a programme", () => {
    expect(canManageAcademicMasters(["STUDENT"])).toBe(false);
    expect(() => assertCanManageAcademicMasters(["STUDENT"])).toThrow(AppError);
  });

  it("MASTER-04 Faculty cannot create a programme", () => {
    expect(() => assertCanManageAcademicMasters(["FACULTY"])).toThrow(AppError);
  });

  it("MASTER-05 Coordinator cannot create a programme until separately approved", () => {
    expect(canManageAcademicMasters(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanManageAcademicMasters(["FACULTY_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanReadAcademicMasters(["FACULTY_COORDINATOR"])).not.toThrow();
  });

  it("MASTER-14 unauthorized roles cannot invoke mutations", () => {
    expect(() => assertCanManageAcademicMasters([])).toThrow(AppError);
    expect(() => assertCanReadAcademicMasters(["FACULTY"])).toThrow(AppError);
    expect(() => assertCanReadAcademicMasters(["STUDENT"])).toThrow(AppError);
  });
});
