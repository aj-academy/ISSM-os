import { describe, expect, it } from "vitest";
import {
  ADMISSION_DEFAULT_TEMPLATES,
  ADMISSION_DEFAULT_TEMPLATE_CODES,
  unknownVariablesInDefaultTemplate,
} from "@/lib/admissions/communications/default-templates";
import { ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST } from "@/lib/admissions/communications/policy";
import { validateAdmissionUpload } from "@/lib/admissions/document-file-policy";
import {
  FORM_UPLOAD_ALLOWED_MIME_TYPES,
  FORM_UPLOAD_MAX_FILE_MB,
  buildFormUploadStoragePath,
  documentTypeCodeFromMappingKey,
  isFormUploadAnswer,
  stripFilesFromAnswers,
} from "@/lib/admissions/form-upload-policy";
import { publicFormRateBucketKey } from "@/lib/admissions/rate-limit-helpers";

function bufferOf(bytes: number[], padTo = bytes.length) {
  const data = new Uint8Array(padTo);
  data.set(bytes);
  return data.buffer;
}

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function validate(overrides: Partial<Parameters<typeof validateAdmissionUpload>[0]>) {
  const buffer = overrides.buffer ?? bufferOf(PDF, 64);
  return validateAdmissionUpload({
    fileName: "marksheet.pdf",
    declaredType: "application/pdf",
    fileSize: buffer.byteLength,
    buffer,
    allowedMimeTypes: FORM_UPLOAD_ALLOWED_MIME_TYPES,
    maxFileSizeMb: FORM_UPLOAD_MAX_FILE_MB,
    requireSniffedContent: true,
    ...overrides,
  });
}

describe("default admissions templates", () => {
  it("ships every required template exactly once", () => {
    expect(ADMISSION_DEFAULT_TEMPLATES.map((t) => t.code).sort()).toEqual(
      [...ADMISSION_DEFAULT_TEMPLATE_CODES].sort(),
    );
    expect(ADMISSION_DEFAULT_TEMPLATES.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "Application Received",
        "Application Submitted",
        "Documents Required",
        "Eligibility Update",
        "MET Invitation",
        "MET Reminder",
        "Offer Issued",
        "Selection Update",
        "Interview Reminder",
      ]),
    );
  });

  it("only uses allowlisted variables", () => {
    for (const template of ADMISSION_DEFAULT_TEMPLATES) {
      expect(unknownVariablesInDefaultTemplate(template), template.code).toEqual([]);
    }
    expect(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST).toContain("missing_documents");
  });

  it("never embeds secret links or QA names", () => {
    for (const template of ADMISSION_DEFAULT_TEMPLATES) {
      expect(`${template.name}${template.subject}${template.bodyText}`).not.toMatch(/\bQA\b|https?:|mailto:/i);
    }
  });
});

describe("form upload policy", () => {
  it("accepts a valid PDF within the limit", () => {
    expect(validate({})).toBe("application/pdf");
  });

  it("rejects files above 5 MB", () => {
    const big = bufferOf(PDF, 5 * 1024 * 1024 + 1);
    expect(() => validate({ buffer: big, fileSize: big.byteLength })).toThrow(/maximum size/i);
  });

  it("rejects empty files, disallowed content and mismatched extensions", () => {
    expect(() => validate({ buffer: new ArrayBuffer(0), fileSize: 0 })).toThrow(/empty/i);
    expect(() =>
      validate({ buffer: bufferOf([0x4d, 0x5a, 0, 0], 32), declaredType: "application/pdf" }),
    ).toThrow(/allowed/i);
    expect(() => validate({ fileName: "marksheet.exe" })).toThrow(/extension/i);
    expect(() =>
      validate({ buffer: bufferOf(PNG, 32), declaredType: "application/pdf", fileName: "a.png" }),
    ).toThrow(/does not match/i);
  });

  it("accepts PNG", () => {
    expect(
      validate({ buffer: bufferOf(PNG, 32), declaredType: "image/png", fileName: "photo.png" }),
    ).toBe("image/png");
  });

  it("parses DOCUMENT:<code> mapping keys", () => {
    expect(documentTypeCodeFromMappingKey("DOCUMENT:AADHAAR")).toBe("AADHAAR");
    expect(documentTypeCodeFromMappingKey("EMAIL")).toBeNull();
    expect(documentTypeCodeFromMappingKey("DOCUMENT:")).toBeNull();
    expect(documentTypeCodeFromMappingKey(null)).toBeNull();
  });

  it("scopes storage paths by institution and sanitises the question key", () => {
    const path = buildFormUploadStoragePath({
      institutionId: "inst-1",
      submissionId: "sub-1",
      questionKey: "../marks sheet",
      uniqueId: "u1",
      safeFileName: "a.pdf",
    });
    expect(path.startsWith("inst-1/forms/sub-1/")).toBe(true);
    expect(path).not.toContain("..");
  });

  it("recognises stored upload answers and strips files from payloads", () => {
    expect(
      isFormUploadAnswer({ kind: "FILE_UPLOAD", storage_bucket: "b", storage_path: "p" }),
    ).toBe(true);
    expect(isFormUploadAnswer({ kind: "OTHER" })).toBe(false);
    const file = new File([new Uint8Array([1])], "a.pdf");
    expect(stripFilesFromAnswers({ doc: file, name: "A" })).toEqual({ doc: "[file]", name: "A" });
  });
});

describe("public form rate limiting", () => {
  it("uses a form-specific, opaque bucket key", () => {
    const a = publicFormRateBucketKey("Admission-Form", "203.0.113.5");
    expect(a).toMatch(/^form:admission-form:[0-9a-f]+$/);
    expect(a).not.toContain("203.0.113.5");
    expect(publicFormRateBucketKey("admission-form", "203.0.113.5")).toBe(a);
    expect(publicFormRateBucketKey("admission-form", "203.0.113.6")).not.toBe(a);
    expect(publicFormRateBucketKey("other-form", "203.0.113.5")).not.toBe(a);
  });
});
