import { describe, expect, it } from "vitest";
import {
  assertCanUploadAdmissionsDocuments,
  assertCanVerifyAdmissionsDocuments,
  canUploadAdmissionsDocuments,
  canVerifyAdmissionsDocuments,
} from "@/lib/admissions/access";
import {
  admissionDocumentRequirementInputSchema,
  admissionDocumentTypeInputSchema,
  admissionDocumentUploadMetaSchema,
  admissionDocumentVerifySchema,
} from "@/lib/validation/admissions";
import { AppError } from "@/lib/errors/app-error";
import {
  ADMISSION_APPLICATION_DOCUMENT_TRANSITIONS,
  ADMISSIONS_DOCUMENTS_VERIFIER_ROLES,
  computeAdmissionDocumentCompleteness,
  type AdmissionDocumentChecklistItem,
} from "@/types/admissions";

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("admissions documents authz and validation", () => {
  it("grants upload to application writers and verification to reviewer roles", () => {
    expect(canUploadAdmissionsDocuments(["STUDENT"], true, [], "COUNSELLOR")).toBe(true);
    expect(canUploadAdmissionsDocuments(["STUDENT"], true, [], "PANEL_MEMBER")).toBe(false);
    expect(canVerifyAdmissionsDocuments(["STUDENT"], true, [], "COUNSELLOR")).toBe(false);
    expect(canVerifyAdmissionsDocuments(["STUDENT"], true, [], "APPLICATION_REVIEWER")).toBe(true);
    expect(ADMISSIONS_DOCUMENTS_VERIFIER_ROLES).toContain("ADMISSIONS_MANAGER");
    expect(() => assertCanVerifyAdmissionsDocuments(false)).toThrow(AppError);
    expect(() => assertCanUploadAdmissionsDocuments(false)).toThrow(AppError);
  });

  it("validates document type, requirement and upload metadata", () => {
    expect(
      admissionDocumentTypeInputSchema.safeParse({
        code: "aadhaar",
        name: "Aadhaar",
        category: "IDENTITY",
        allowedMimeTypes: "application/pdf,image/jpeg",
        maxFileSizeMb: 5,
      }).success,
    ).toBe(true);
    expect(
      admissionDocumentTypeInputSchema.safeParse({
        code: "X",
        name: "X",
        category: "IDENTITY",
        allowedMimeTypes: "application/exe",
        maxFileSizeMb: 5,
      }).success,
    ).toBe(false);
    expect(
      admissionDocumentRequirementInputSchema.safeParse({
        admissionProgramOfferingId: UUID,
        documentTypeId: UUID2,
        requirementLevel: "REQUIRED",
        displayOrder: 10,
      }).success,
    ).toBe(true);
    expect(
      admissionDocumentUploadMetaSchema.safeParse({
        applicationId: UUID,
        documentTypeId: UUID2,
      }).success,
    ).toBe(true);
  });

  it("requires rejection reason and blocks invalid transitions", () => {
    expect(
      admissionDocumentVerifySchema.safeParse({
        id: UUID,
        toStatus: "REJECTED",
        reason: "Blurred scan",
      }).success,
    ).toBe(true);
    expect(
      admissionDocumentVerifySchema.safeParse({
        id: UUID,
        toStatus: "REJECTED",
        reason: "",
      }).success,
    ).toBe(false);
    expect(
      admissionDocumentVerifySchema.safeParse({
        id: UUID,
        toStatus: "UPLOADED",
      }).success,
    ).toBe(false);
    expect(ADMISSION_APPLICATION_DOCUMENT_TRANSITIONS.VERIFIED).toEqual([]);
    expect(ADMISSION_APPLICATION_DOCUMENT_TRANSITIONS.REJECTED).toEqual([]);
    expect(ADMISSION_APPLICATION_DOCUMENT_TRANSITIONS.UPLOADED).toContain("VERIFIED");
  });

  it("derives document completeness from checklist items", () => {
    const items: AdmissionDocumentChecklistItem[] = [
      {
        document_type_id: UUID,
        document_type_code: "AADHAAR",
        document_type_name: "Aadhaar",
        document_type_category: "IDENTITY",
        requirement_id: UUID2,
        requirement_level: "REQUIRED",
        display_order: 1,
        instructions: null,
        checklist_status: "VERIFIED",
        current_document: null,
        versions: [],
        allowed_mime_types: ["application/pdf"],
        max_file_size_mb: 5,
      },
      {
        document_type_id: UUID2,
        document_type_code: "MARKSHEET",
        document_type_name: "Marksheet",
        document_type_category: "ACADEMIC",
        requirement_id: UUID,
        requirement_level: "REQUIRED",
        display_order: 2,
        instructions: null,
        checklist_status: "MISSING",
        current_document: null,
        versions: [],
        allowed_mime_types: ["application/pdf"],
        max_file_size_mb: 5,
      },
      {
        document_type_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        document_type_code: "EXP",
        document_type_name: "Experience",
        document_type_category: "EMPLOYMENT",
        requirement_id: null,
        requirement_level: "OPTIONAL",
        display_order: 3,
        instructions: null,
        checklist_status: "OPTIONAL_MISSING",
        current_document: null,
        versions: [],
        allowed_mime_types: ["application/pdf"],
        max_file_size_mb: 5,
      },
    ];
    const incomplete = computeAdmissionDocumentCompleteness(items);
    expect(incomplete.state).toBe("INCOMPLETE");
    expect(incomplete.summary).toBe("1 / 2 required verified");

    items[1]!.checklist_status = "REJECTED";
    expect(computeAdmissionDocumentCompleteness(items).state).toBe("ACTION_REQUIRED");

    items[1]!.checklist_status = "UNDER_REVIEW";
    expect(computeAdmissionDocumentCompleteness(items).state).toBe("UNDER_REVIEW");

    items[1]!.checklist_status = "VERIFIED";
    expect(computeAdmissionDocumentCompleteness(items).state).toBe("COMPLETE");

    const noneRequired = computeAdmissionDocumentCompleteness([]);
    expect(noneRequired.state).toBe("COMPLETE");
    expect(noneRequired.requiredTotal).toBe(0);
    expect(noneRequired.summary).toBe("No documents required");
  });
});
