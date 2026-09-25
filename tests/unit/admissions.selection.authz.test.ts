import { describe, expect, it } from "vitest";
import {
  assertCanManageAdmissionsOffers,
  assertCanManageAdmissionsSelection,
  canManageAdmissionsOffers,
  canManageAdmissionsSelection,
} from "@/lib/admissions/access";
import { AppError } from "@/lib/errors/app-error";
import { ADMISSIONS_SELECTION_MANAGER_ROLES } from "@/types/admissions";

describe("admissions selection + offers authz", () => {
  it("grants selection and offer management only to ADMISSIONS_MANAGER", () => {
    expect(
      canManageAdmissionsSelection(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canManageAdmissionsOffers(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);

    expect(canManageAdmissionsSelection(["STUDENT"], true, [], "COUNSELLOR")).toBe(
      false,
    );
    expect(canManageAdmissionsOffers(["STUDENT"], true, [], "COUNSELLOR")).toBe(
      false,
    );

    expect(
      canManageAdmissionsSelection(["STUDENT"], true, [], "PANEL_MEMBER"),
    ).toBe(false);
    expect(canManageAdmissionsOffers(["STUDENT"], true, [], "PANEL_MEMBER")).toBe(
      false,
    );

    expect(
      canManageAdmissionsSelection(["STUDENT"], true, [], "APPLICATION_REVIEWER"),
    ).toBe(false);
    expect(
      canManageAdmissionsOffers(["STUDENT"], true, [], "APPLICATION_REVIEWER"),
    ).toBe(false);

    expect(ADMISSIONS_SELECTION_MANAGER_ROLES).toContain("ADMISSIONS_MANAGER");
    expect(() => assertCanManageAdmissionsSelection(false)).toThrow(AppError);
    expect(() => assertCanManageAdmissionsOffers(false)).toThrow(AppError);
  });
});
