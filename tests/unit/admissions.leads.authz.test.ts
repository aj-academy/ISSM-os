import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManageAdmissionsLeads,
  canManageAdmissionsLeads,
} from "@/lib/admissions/access";
import {
  admissionLeadConvertSchema,
  admissionLeadFollowupInputSchema,
  admissionLeadInputSchema,
  admissionLeadStatusSchema,
} from "@/lib/validation/admissions";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import {
  ADMISSION_LEAD_TRANSITIONS,
  ADMISSIONS_LEADS_WRITER_ROLES,
  ADMISSIONS_STAFF_ROLES,
} from "@/types/admissions";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";
const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("admissions leads validation and authz", () => {
  it("accepts valid lead payloads and rejects invalid contact data", () => {
    expect(
      admissionLeadInputSchema.safeParse({
        firstName: "Riya",
        lastName: "Shah",
        email: "riya@example.com",
        mobile: "9876543210",
        source: "WEBSITE",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadInputSchema.safeParse({
        firstName: "Riya",
        lastName: "Shah",
        email: "bad",
        mobile: "9876543210",
        source: "WEBSITE",
      }).success,
    ).toBe(false);
    expect(
      admissionLeadInputSchema.safeParse({
        firstName: "Riya",
        lastName: "Shah",
        mobile: "12",
        source: "PHONE",
      }).success,
    ).toBe(false);
  });

  it("validates follow-up and conversion payloads", () => {
    expect(
      admissionLeadFollowupInputSchema.safeParse({
        leadId: UUID,
        followUpType: "CALL",
        summary: "Discussed MBA options",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadConvertSchema.safeParse({
        leadId: UUID,
        admissionProgramOfferingId: UUID,
        awardingUniversityId: UUID,
        mode: "EXISTING",
        applicantId: UUID,
      }).success,
    ).toBe(true);
    expect(
      admissionLeadConvertSchema.safeParse({
        leadId: UUID,
        admissionProgramOfferingId: UUID,
        awardingUniversityId: UUID,
        mode: "EXISTING",
      }).success,
    ).toBe(false);
    expect(
      admissionLeadConvertSchema.safeParse({
        leadId: UUID,
        admissionProgramOfferingId: UUID,
        mode: "NEW",
        firstName: "Riya",
        lastName: "Shah",
        email: "riya@example.com",
        mobile: "9876543210",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadConvertSchema.safeParse({
        leadId: UUID,
        admissionProgramOfferingId: UUID,
        awardingUniversityId: null,
        mode: "EXISTING",
        applicantId: UUID,
      }).success,
    ).toBe(true);
    expect(
      admissionLeadConvertSchema.safeParse({
        leadId: UUID,
        admissionProgramOfferingId: UUID,
        awardingUniversityId: UUID,
        mode: "NEW",
        firstName: "Riya",
        lastName: "Shah",
        email: "riya@example.com",
        mobile: "9876543210",
      }).success,
    ).toBe(true);
  });

  it("limits lead writers to admin/manager/counsellor and elevated admins", () => {
    expect(canManageAdmissionsLeads(["SUPER_ADMIN"], true)).toBe(true);
    for (const role of ADMISSIONS_LEADS_WRITER_ROLES) {
      expect(canManageAdmissionsLeads([], true, [], role)).toBe(true);
    }
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if ((ADMISSIONS_LEADS_WRITER_ROLES as readonly string[]).includes(role)) continue;
      expect(canManageAdmissionsLeads([], true, [], role)).toBe(false);
    }
    expect(() => assertCanManageAdmissionsLeads(false)).toThrow(AppError);
  });

  it("documents lead transitions and blocks arbitrary converted status changes", () => {
    expect(ADMISSION_LEAD_TRANSITIONS.NEW).toContain("CONTACTED");
    expect(ADMISSION_LEAD_TRANSITIONS.QUALIFIED).not.toContain("CONVERTED");
    expect(ADMISSION_LEAD_TRANSITIONS.CONVERTED).toEqual([]);
    expect(admissionLeadStatusSchema.safeParse({ id: UUID, status: "CONVERTED" }).success).toBe(
      true,
    );
    expect(() => resolveInstitutionId(INST_A, INST_B)).toThrow(AppError);
  });

  it("exposes Leads in Admissions navigation ahead of Applications", () => {
    const links = getAdmissionsNavLinks(false, false);
    const keys = links.map((link) => link.key);
    expect(keys).toContain("leads");
    expect(keys).toContain("applications");
    expect(keys.indexOf("leads")).toBeLessThan(keys.indexOf("applications"));
  });
});
