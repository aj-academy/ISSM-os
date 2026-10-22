import { describe, expect, it } from "vitest";
import {
  buildAcademicComplianceStoragePath,
  isAcademicComplianceStoragePath,
  validateAcademicComplianceRequirementUpsert,
  validateAcademicComplianceTransition,
  validateAcademicComplianceUploadInput,
} from "@/lib/validation/academic-document-compliance";
import {
  ACADEMIC_COMPLIANCE_SUBMISSION_TRANSITIONS,
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  deriveChecklistStatus,
  isAllowedAcademicComplianceTransition,
} from "@/types/academic-document-compliance";

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UUID3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const UUID4 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

describe("academic document compliance contracts", () => {
  it("validates requirement upsert schema fields", () => {
    expect(
      validateAcademicComplianceRequirementUpsert({
        title: "Degree certificate",
        category: "STUDENT_CERTIFICATE",
        requirementLevel: "REQUIRED",
      }),
    ).toEqual([]);

    expect(
      validateAcademicComplianceRequirementUpsert({
        title: "",
        category: "STUDENT_CERTIFICATE",
        requirementLevel: "REQUIRED",
      }).some((issue) => issue.field === "title"),
    ).toBe(true);

    expect(
      validateAcademicComplianceRequirementUpsert({
        title: "Notes",
        category: "FACULTY_SUPPORTING_FILE" as never,
        requirementLevel: "REQUIRED",
      }).some((issue) => issue.field === "category"),
    ).toBe(true);
  });

  it("enforces MIME allowlist, extension match, and max size", () => {
    expect(
      validateAcademicComplianceUploadInput({
        requirementId: UUID,
        fileName: "scan.pdf",
        mimeType: "application/pdf",
        byteSize: 1024,
      }),
    ).toEqual([]);

    expect(
      validateAcademicComplianceUploadInput({
        requirementId: UUID,
        fileName: "scan.exe",
        mimeType: "application/pdf",
        byteSize: 1024,
      }).some((issue) => issue.field === "fileName"),
    ).toBe(true);

    expect(
      validateAcademicComplianceUploadInput({
        requirementId: UUID,
        fileName: "../escape.pdf",
        mimeType: "application/pdf",
        byteSize: 1024,
      }).some((issue) => issue.field === "fileName"),
    ).toBe(true);

    expect(
      validateAcademicComplianceUploadInput({
        requirementId: UUID,
        fileName: "scan.pdf",
        mimeType: "application/pdf",
        byteSize: ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES + 1,
      }).some((issue) => issue.field === "byteSize"),
    ).toBe(true);

    expect(ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
    ]);
  });

  it("builds and recognizes submission storage paths", () => {
    const path = buildAcademicComplianceStoragePath({
      institutionId: UUID,
      requirementId: UUID2,
      studentProfileId: UUID3,
      submissionId: UUID4,
      version: 2,
      fileName: "My File (1).PDF",
    });
    expect(path).toBe(
      `${UUID}/submissions/${UUID2}/${UUID3}/${UUID4}/v2/My File (1).PDF`,
    );
    expect(isAcademicComplianceStoragePath(path)).toBe(true);
    expect(isAcademicComplianceStoragePath(`${UUID}/STUDENT/${UUID3}/${UUID4}/file.pdf`)).toBe(
      false,
    );
  });

  it("allows only valid status transitions and requires reject/correction reasons", () => {
    expect(isAllowedAcademicComplianceTransition("UPLOADED", "VERIFIED")).toBe(true);
    expect(isAllowedAcademicComplianceTransition("VERIFIED", "REJECTED")).toBe(false);
    expect(ACADEMIC_COMPLIANCE_SUBMISSION_TRANSITIONS.UNDER_REVIEW).toContain(
      "CORRECTION_REQUIRED",
    );

    expect(
      validateAcademicComplianceTransition(
        {
          submissionId: UUID,
          toStatus: "REJECTED",
          reason: "",
          expectedVersion: 1,
        },
        "UPLOADED",
      ).some((issue) => issue.field === "reason"),
    ).toBe(true);

    expect(
      validateAcademicComplianceTransition(
        {
          submissionId: UUID,
          toStatus: "VERIFIED",
          expectedVersion: 1,
        },
        "UPLOADED",
      ),
    ).toEqual([]);

    expect(
      validateAcademicComplianceTransition(
        {
          submissionId: UUID,
          toStatus: "VERIFIED",
          expectedVersion: 1,
        },
        "REJECTED",
      ).some((issue) => issue.field === "toStatus"),
    ).toBe(true);
  });

  it("derives checklist status including overdue", () => {
    expect(
      deriveChecklistStatus({
        submissionStatus: null,
        dueAt: "2000-01-01T00:00:00.000Z",
        now: new Date("2026-01-01T00:00:00.000Z"),
      }),
    ).toBe("OVERDUE");
    expect(
      deriveChecklistStatus({
        submissionStatus: "UNDER_REVIEW",
        dueAt: "2000-01-01T00:00:00.000Z",
      }),
    ).toBe("PENDING");
    expect(
      deriveChecklistStatus({
        submissionStatus: "CORRECTION_REQUIRED",
        dueAt: null,
      }),
    ).toBe("CORRECTION_REQUIRED");
  });
});
