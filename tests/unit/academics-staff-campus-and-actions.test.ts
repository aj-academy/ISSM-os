import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatAssignedCampusNames,
  resolveAcademicsStaffActionState,
} from "@/lib/academic/staff-campus-display";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics staff campus display", () => {
  it("displays Alagappa for ALU", () => {
    expect(formatAssignedCampusNames([{ code: "ALU", name: "Alagappa", displayOrder: 1 }])).toBe(
      "Alagappa",
    );
    expect(formatAssignedCampusNames([{ code: "ALU", name: "ALU" }])).toBe("Alagappa");
  });

  it("displays Malaysian for MUST", () => {
    expect(formatAssignedCampusNames([{ code: "MUST", name: "Malaysian", displayOrder: 2 }])).toBe(
      "Malaysian",
    );
    expect(formatAssignedCampusNames([{ code: "MUST", name: "" }])).toBe("Malaysian");
  });

  it("displays both campus names in canonical order for dual-campus users", () => {
    expect(
      formatAssignedCampusNames([
        { code: "MUST", name: "Malaysian", displayOrder: 2 },
        { code: "ALU", name: "Alagappa", displayOrder: 1 },
      ]),
    ).toBe("Alagappa, Malaysian");
  });

  it("displays Not assigned when no verified campus assignment exists", () => {
    expect(formatAssignedCampusNames([])).toBe("Not assigned");
  });

  it("deduplicates repeated campus assignments cleanly", () => {
    expect(
      formatAssignedCampusNames([
        { code: "ALU", name: "Alagappa", displayOrder: 1 },
        { code: "ALU", name: "Alagappa", displayOrder: 1 },
      ]),
    ).toBe("Alagappa");
  });
});

describe("Academics staff action state (Edit / Delete / single dynamic Enable or Disable)", () => {
  const actorId = "11111111-1111-4111-8111-111111111111";
  const staffId = "22222222-2222-4222-8222-222222222222";

  it("exposes Edit, Delete, and Disable for an active eligible staff member", () => {
    expect(
      resolveAcademicsStaffActionState({
        actorUserId: actorId,
        targetUserId: staffId,
        accountStatus: "ACTIVE",
        academicsAccessStatus: "ACTIVE",
        targetIsProtectedAdmin: false,
      }),
    ).toEqual({
      canEdit: true,
      canDelete: true,
      canToggleStatus: true,
      statusAction: "DISABLE",
      statusActionLabel: "Disable",
    });
  });

  it("exposes Edit, Delete, and Enable for a disabled eligible staff member", () => {
    expect(
      resolveAcademicsStaffActionState({
        actorUserId: actorId,
        targetUserId: staffId,
        accountStatus: "ACTIVE",
        academicsAccessStatus: "INACTIVE",
        targetIsProtectedAdmin: false,
      }),
    ).toEqual({
      canEdit: true,
      canDelete: true,
      canToggleStatus: true,
      statusAction: "ENABLE",
      statusActionLabel: "Enable",
    });
  });

  it("blocks self-lockout and protected admin mutations", () => {
    expect(
      resolveAcademicsStaffActionState({
        actorUserId: actorId,
        targetUserId: actorId,
        accountStatus: "ACTIVE",
        academicsAccessStatus: "ACTIVE",
        targetIsProtectedAdmin: false,
      }),
    ).toEqual({
      canEdit: false,
      canDelete: false,
      canToggleStatus: false,
      statusAction: null,
      statusActionLabel: null,
    });

    expect(
      resolveAcademicsStaffActionState({
        actorUserId: actorId,
        targetUserId: staffId,
        accountStatus: "ACTIVE",
        academicsAccessStatus: "ACTIVE",
        targetIsProtectedAdmin: true,
      }),
    ).toEqual({
      canEdit: false,
      canDelete: false,
      canToggleStatus: false,
      statusAction: null,
      statusActionLabel: null,
    });
  });

  it("refuses automatic Academics reactivation for SUSPENDED or platform-INACTIVE accounts", () => {
    const suspended = resolveAcademicsStaffActionState({
      actorUserId: actorId,
      targetUserId: staffId,
      accountStatus: "SUSPENDED",
      academicsAccessStatus: "INACTIVE",
      targetIsProtectedAdmin: false,
    });
    expect(suspended.canToggleStatus).toBe(false);
    expect(suspended.statusAction).toBeNull();

    const platformDisabled = resolveAcademicsStaffActionState({
      actorUserId: actorId,
      targetUserId: staffId,
      accountStatus: "INACTIVE",
      academicsAccessStatus: "INACTIVE",
      targetIsProtectedAdmin: false,
    });
    expect(platformDisabled.canToggleStatus).toBe(false);
    expect(platformDisabled.statusAction).toBeNull();
  });
});

describe("Academics Staff Access service & UI security contracts", () => {
  const service = read("src/server/services/academic-mapping/staff-invite.ts");
  const workspace = read("src/components/academic/academics-team-workspace.tsx");

  it("keeps Disable/Enable and Delete strictly module-scoped without touching shared Auth or Admissions", () => {
    const setStatusBody = service.slice(
      service.indexOf("export async function setAcademicsStaffStatus"),
      service.indexOf("export async function updateAcademicsStaffMember"),
    );
    expect(setStatusBody).not.toContain("syncAppUserStatus");
    expect(setStatusBody).not.toContain("admissions_staff_memberships");
    expect(setStatusBody).not.toContain("deleteUser");
    expect(setStatusBody).toContain('module: "ACADEMICS"');
    expect(setStatusBody).toContain("ACADEMICS_STAFF_DISABLED");
    expect(setStatusBody).toContain("ACADEMICS_STAFF_ENABLED");
    expect(setStatusBody).toContain("Suspended accounts cannot be enabled or disabled");

    const removeBody = service.slice(
      service.indexOf("export async function removeAcademicsStaffMember"),
    );
    expect(removeBody).not.toContain(".delete()");
    expect(removeBody).not.toContain("deleteUser");
    expect(removeBody).not.toContain("admissions_staff_memberships");
    expect(removeBody).toContain("ACADEMICS_STAFF_REMOVED");
    expect(removeBody).toContain("MODULE_SCOPED_SOFT_REMOVAL");
  });

  it("renders Campus column and icon-only Edit, View, Delete, and one dynamic Disable/Enable action", () => {
    expect(workspace).toContain(">Campus<");
    expect(workspace).toContain("row.campusDisplay");
    expect(workspace).toContain("AcademicIconAction");
    expect(workspace).toContain('data-action="EDIT"');
    expect(workspace).toContain('data-action="VIEW"');
    expect(workspace).toContain('data-action="DELETE"');
    expect(workspace).toContain("data-action={row.statusAction}");
    expect(workspace).toContain('icon={row.statusAction === "DISABLE" ? "disable" : "enable"}');
    expect(workspace).not.toMatch(/>\s*Edit\s*</);
    expect(workspace).not.toMatch(/>\s*Delete\s*</);
    expect(workspace).not.toMatch(/>\s*Enable\s*</);
    expect(workspace).not.toMatch(/>\s*Disable\s*</);
  });
});
