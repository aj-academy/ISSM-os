import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManageAdmissionsSetup,
  canManageAdmissionsSetup,
  canManageAdmissionsTeam,
} from "@/lib/admissions/access";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  ADMISSION_CYCLE_TRANSITIONS,
  ADMISSION_INTAKE_TRANSITIONS,
  ADMISSION_PROGRAM_OFFERING_TRANSITIONS,
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
} from "@/types/admissions";
import {
  admissionCycleInputSchema,
  admissionIntakeInputSchema,
  admissionProgramOfferingInputSchema,
} from "@/lib/validation/admissions";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";
const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("admissions masters authorization and validation", () => {
  it("allows Super Admin, Admissions Admin and Admissions Manager to manage setup", () => {
    expect(canManageAdmissionsSetup(["SUPER_ADMIN"], true)).toBe(true);
    expect(
      canManageAdmissionsSetup(["MODULE_ADMIN"], true, [
        { module: "ADMISSIONS", role: "MODULE_ADMIN" },
      ]),
    ).toBe(true);
    expect(canManageAdmissionsSetup([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
    expect(canManageAdmissionsSetup([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(() => assertCanManageAdmissionsSetup(true)).not.toThrow();
  });

  it("denies non-manager Admissions roles including vendor and auditor", () => {
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if (role === "ADMISSIONS_ADMIN" || role === "ADMISSIONS_MANAGER") continue;
      expect(canManageAdmissionsSetup([], true, [], role)).toBe(false);
    }
    expect(canManageAdmissionsTeam([], true)).toBe(false);
    expect(() => assertCanManageAdmissionsSetup(false)).toThrow(AppError);
  });

  it("rejects client-supplied foreign institution values", () => {
    expect(() => resolveInstitutionId(INST_A, INST_B)).toThrow(AppError);
    expect(resolveInstitutionId(INST_A, INST_A)).toBe(INST_A);
    expect(resolveInstitutionId(INST_A, "")).toBe(INST_A);
  });

  it("rejects invalid cycle, intake and offering payloads", () => {
    expect(
      admissionCycleInputSchema.safeParse({
        code: "AY26",
        name: "2026",
        academicYearLabel: "2026-27",
        startsOn: "2026-08-01",
        endsOn: "2026-07-01",
      }).success,
    ).toBe(false);
    expect(
      admissionIntakeInputSchema.safeParse({
        admissionCycleId: USER,
        code: "INT1",
        name: "Intake 1",
        startsOn: "2026-09-01",
        endsOn: "2026-08-01",
      }).success,
    ).toBe(false);
    expect(
      admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: USER,
        programmeId: USER,
        applicationOpensAt: "2026-09-10T10:00:00.000Z",
        applicationClosesAt: "2026-09-01T10:00:00.000Z",
        seatCapacity: 0,
        waitlistCapacity: -1,
      }).success,
    ).toBe(false);
    expect(
      admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: USER,
        programmeId: USER,
        applicationOpensAt: "2026-09-01T10:00:00.000Z",
        applicationClosesAt: "2026-09-10T10:00:00.000Z",
        seatCapacity: 30,
        waitlistCapacity: 5,
        institution_id: INST_B,
      }).success,
    ).toBe(false);
  });

  it("encodes explicit lifecycle transitions and keeps PANEL_MEMBER label", () => {
    expect(ADMISSION_CYCLE_TRANSITIONS.DRAFT).toEqual(["ACTIVE", "ARCHIVED"]);
    expect(ADMISSION_CYCLE_TRANSITIONS.ARCHIVED).toEqual([]);
    expect(ADMISSION_INTAKE_TRANSITIONS.ACTIVE).toEqual(["CLOSED"]);
    expect(ADMISSION_PROGRAM_OFFERING_TRANSITIONS.OPEN).toEqual(["PAUSED", "CLOSED"]);
    expect(ADMISSION_PROGRAM_OFFERING_TRANSITIONS.PAUSED).toEqual(["OPEN", "CLOSED"]);
    expect(ADMISSIONS_STAFF_ROLE_LABELS.PANEL_MEMBER).toBe("Interview Panel Member");
    expect(ADMISSIONS_STAFF_ROLES).not.toContain("FINANCE_OFFICER");
  });

  it("shows Admissions Setup navigation only to setup managers", () => {
    expect(getAdmissionsNavLinks(true, true).some((link) => link.key === "settings")).toBe(true);
    expect(getAdmissionsNavLinks(false, true).some((link) => link.key === "settings")).toBe(true);
    expect(getAdmissionsNavLinks(false, false).some((link) => link.key === "settings")).toBe(false);
    expect(
      resolveSidebarLinks("Admissions Manager", "ADMISSIONS").some((link) => link.key === "settings"),
    ).toBe(true);
    expect(
      resolveSidebarLinks("Counsellor", "ADMISSIONS").some((link) => link.key === "settings"),
    ).toBe(false);
    expect(
      resolveSidebarLinks("Interview Panel Member", "ADMISSIONS").some(
        (link) => link.key === "settings",
      ),
    ).toBe(false);
  });
});
