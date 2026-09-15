import { describe, expect, it } from "vitest";
import { assertCanManageTimetable } from "@/lib/academic/authz";
import { AppError } from "@/lib/errors/app-error";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { selectActiveRecipientIds } from "@/lib/timetable/recipients";

describe("timetable authorization", () => {
  it("TT-BASE-01 Super Admin can manage timetable", () => {
    expect(() => assertCanManageTimetable(["SUPER_ADMIN"])).not.toThrow();
  });

  it("TT-BASE-02 Coordinator can manage timetable inside later scope checks", () => {
    expect(() => assertCanManageTimetable(["FACULTY_COORDINATOR"])).not.toThrow();
  });

  it("TT-BASE-04 Faculty cannot create or edit timetable", () => {
    expect(() => assertCanManageTimetable(["FACULTY"])).toThrow(AppError);
  });

  it("TT-BASE-05 Student cannot create or edit timetable", () => {
    expect(() => assertCanManageTimetable(["STUDENT"])).toThrow(AppError);
  });

  it("SEC-TT-01 institution ID spoofing is blocked", () => {
    expect(() =>
      resolveInstitutionId("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"),
    ).toThrow(AppError);
  });
});

describe("timetable recipient resolver helpers", () => {
  it("TT-NOTIFY-02 excludes inactive and suspended users", () => {
    expect(
      selectActiveRecipientIds([
        { id: "u1", status: "ACTIVE" },
        { id: "u2", status: "INACTIVE" },
        { id: "u3", status: "SUSPENDED" },
      ]),
    ).toEqual(["u1"]);
  });

  it("TT-NOTIFY-03 deduplicates users", () => {
    expect(
      selectActiveRecipientIds([
        { id: "u1", status: "ACTIVE" },
        { id: "u1", status: "ACTIVE" },
      ]),
    ).toEqual(["u1"]);
  });
});
