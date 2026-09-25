import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManageAdmissionsApplications,
  canManageAdmissionsApplications,
} from "@/lib/admissions/access";
import {
  admissionApplicantInputSchema,
  admissionApplicationCreateSchema,
  admissionApplicationDraftUpdateSchema,
} from "@/lib/validation/admissions";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  ADMISSION_APPLICATION_TRANSITIONS,
  ADMISSIONS_APPLICATIONS_WRITER_ROLES,
  ADMISSIONS_STAFF_ROLES,
} from "@/types/admissions";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";
const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("admissions applicant/application validation and authz", () => {
  it("accepts valid applicant payloads and rejects invalid email/mobile", () => {
    expect(
      admissionApplicantInputSchema.safeParse({
        firstName: "Asha",
        middleName: "",
        lastName: "Nair",
        email: "asha@example.com",
        mobile: "9876543210",
        alternateMobile: "",
        dateOfBirth: "2001-05-12",
      }).success,
    ).toBe(true);
    expect(
      admissionApplicantInputSchema.safeParse({
        firstName: "Asha",
        lastName: "Nair",
        email: "not-an-email",
        mobile: "9876543210",
      }).success,
    ).toBe(false);
    expect(
      admissionApplicantInputSchema.safeParse({
        firstName: "Asha",
        lastName: "Nair",
        email: "asha@example.com",
        mobile: "12",
      }).success,
    ).toBe(false);
    expect(
      admissionApplicantInputSchema.safeParse({
        firstName: "",
        lastName: "Nair",
        email: "asha@example.com",
        mobile: "9876543210",
      }).success,
    ).toBe(false);
  });

  it("requires applicant and offering for application create/update", () => {
    expect(
      admissionApplicationCreateSchema.safeParse({
        applicantId: UUID,
        admissionProgramOfferingId: UUID,
      }).success,
    ).toBe(true);
    expect(
      admissionApplicationCreateSchema.safeParse({
        applicantId: "bad",
        admissionProgramOfferingId: UUID,
      }).success,
    ).toBe(false);
    expect(
      admissionApplicationDraftUpdateSchema.safeParse({
        id: UUID,
        admissionProgramOfferingId: UUID,
      }).success,
    ).toBe(true);
  });

  it("limits application writers to admin/manager/counsellor/reviewer and elevated admins", () => {
    expect(canManageAdmissionsApplications(["SUPER_ADMIN"], true)).toBe(true);
    expect(
      canManageAdmissionsApplications(["MODULE_ADMIN"], true, [
        { module: "ADMISSIONS", role: "MODULE_ADMIN" },
      ]),
    ).toBe(true);
    for (const role of ADMISSIONS_APPLICATIONS_WRITER_ROLES) {
      expect(canManageAdmissionsApplications([], true, [], role)).toBe(true);
    }
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if ((ADMISSIONS_APPLICATIONS_WRITER_ROLES as readonly string[]).includes(role)) continue;
      expect(canManageAdmissionsApplications([], true, [], role)).toBe(false);
    }
    expect(() => assertCanManageAdmissionsApplications(false)).toThrow(AppError);
  });

  it("rejects spoofed institution ids and documents allowed transitions", () => {
    expect(() => resolveInstitutionId(INST_A, INST_B)).toThrow(AppError);
    expect(resolveInstitutionId(INST_A, INST_A)).toBe(INST_A);
    expect(ADMISSION_APPLICATION_TRANSITIONS.DRAFT).toEqual(["SUBMITTED", "CANCELLED"]);
    expect(ADMISSION_APPLICATION_TRANSITIONS.SUBMITTED).toEqual(["CANCELLED"]);
    expect(ADMISSION_APPLICATION_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("exposes Applications in Admissions navigation for all staff", () => {
    const links = getAdmissionsNavLinks(false, false);
    expect(links.some((link) => link.href === "/admissions/applications")).toBe(true);
    expect(links.some((link) => link.label === "Dashboard")).toBe(true);
  });
});
