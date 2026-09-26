import { describe, expect, it } from "vitest";
import {
  assertCanManageAdmissionsConfirmations,
  canManageAdmissionsConfirmations,
} from "@/lib/admissions/access";
import { AppError } from "@/lib/errors/app-error";

describe("admissions confirmation authz", () => {
  it("grants confirmation management to managers and admins only", () => {
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "ADMISSIONS_ADMIN"),
    ).toBe(true);

    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "COUNSELLOR"),
    ).toBe(false);
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "PANEL_MEMBER"),
    ).toBe(false);
    expect(
      canManageAdmissionsConfirmations(
        ["STUDENT"],
        true,
        [],
        "APPLICATION_REVIEWER",
      ),
    ).toBe(false);

    expect(() => assertCanManageAdmissionsConfirmations(false)).toThrow(AppError);
  });

  it("blocks counsellor and panel member from post-handover cancellation path", () => {
    // Cancel RPC uses is_admissions_confirmation_manager — same gate as confirmation write.
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "COUNSELLOR"),
    ).toBe(false);
    expect(
      canManageAdmissionsConfirmations(["STUDENT"], true, [], "PANEL_MEMBER"),
    ).toBe(false);
  });
});
