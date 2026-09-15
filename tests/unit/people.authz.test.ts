import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  assertCanAccessImports,
  assertCanManagePeople,
  assertOwnsFaculty,
  assertOwnsStudent,
  canManagePeople,
} from "@/server/authz/people";
import { userStatusForFaculty, userStatusForStudent } from "@/lib/people/account-status";

describe("people authorization", () => {
  it("STU-01 Super Admin can manage students", () => {
    expect(canManagePeople(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManagePeople(["SUPER_ADMIN"])).not.toThrow();
  });

  it("STU-05 Student cannot list or manage students", () => {
    expect(canManagePeople(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePeople(["STUDENT"])).toThrow(AppError);
  });

  it("STU-04 Student cannot claim another student profile", () => {
    expect(() => assertOwnsStudent("user-a", "user-b")).toThrow(AppError);
    expect(() => assertOwnsStudent("user-a", "user-a")).not.toThrow();
  });

  it("STU-06 Student cannot change own role or status through management authz", () => {
    expect(() => assertCanManagePeople(["STUDENT"])).toThrow(AppError);
  });

  it("STU-07 inactive student statuses disable application access", () => {
    expect(userStatusForStudent("ACTIVE")).toBe("ACTIVE");
    expect(userStatusForStudent("INACTIVE")).toBe("INACTIVE");
    expect(userStatusForStudent("COMPLETED")).toBe("INACTIVE");
    expect(userStatusForStudent("DISCONTINUED")).toBe("INACTIVE");
  });

  it("STU-08 institution spoofing is rejected", () => {
    expect(() =>
      resolveInstitutionId("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"),
    ).toThrow(AppError);
    expect(
      resolveInstitutionId("11111111-1111-4111-8111-111111111111", "11111111-1111-4111-8111-111111111111"),
    ).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("FAC-03 Faculty can only assert own faculty profile", () => {
    expect(() => assertOwnsFaculty("fac-a", "fac-b")).toThrow(AppError);
    expect(() => assertOwnsFaculty("fac-a", "fac-a")).not.toThrow();
  });

  it("FAC-04 Faculty cannot manage student lists", () => {
    expect(() => assertCanManagePeople(["FACULTY"])).toThrow(AppError);
  });

  it("FAC-05 Faculty cannot change role or status", () => {
    expect(() => assertCanManagePeople(["FACULTY"])).toThrow(AppError);
    expect(userStatusForFaculty("INACTIVE")).toBe("INACTIVE");
  });

  it("IMP-07 unauthorized roles cannot access imports", () => {
    expect(() => assertCanAccessImports(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanAccessImports(["FACULTY"])).toThrow(AppError);
    expect(() => assertCanAccessImports(["FACULTY_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanAccessImports(["SUPER_ADMIN"])).not.toThrow();
  });
});
