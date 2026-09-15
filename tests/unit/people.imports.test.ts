import { describe, expect, it } from "vitest";
import { parseCsv, escapeCsvCell } from "@/lib/imports/csv";
import { buildImportErrorCsv } from "@/lib/imports/error-report";
import { hasPasswordLikeKey, sanitizeImportRaw } from "@/lib/imports/sanitize";
import { importConfirmMode } from "@/lib/imports/confirm-mode";
import {
  validateFacultyImportRow,
  validateStudentImportRow,
  type MasterLookup,
} from "@/server/services/imports/validate";

function emptyLookup(): MasterLookup {
  return {
    programmes: new Map(),
    academicYears: new Map(),
    batches: new Map(),
    semesters: new Map(),
    sections: new Map(),
    specializations: new Map(),
  };
}

describe("import preview validation", () => {
  it("IMP-01 valid student identity preview succeeds", () => {
    const result = validateStudentImportRow(
      {
        register_number: "STU-1001",
        student_name: "Test Student A",
        official_email: "student.a@example.com",
        status: "ACTIVE",
      },
      emptyLookup(),
      new Set(),
      new Set(),
    );
    expect(result.status).toBe("VALID");
    expect(result.errors).toEqual([]);
    expect(result.pendingAcademicMapping).toBeNull();
  });

  it("IMP-02 duplicate student in the same file is reported", () => {
    const seenRegisters = new Set<string>();
    const seenEmails = new Set<string>();
    validateStudentImportRow(
      {
        register_number: "STU-1001",
        student_name: "Test Student A",
        official_email: "a@example.com",
      },
      emptyLookup(),
      seenRegisters,
      seenEmails,
    );
    const duplicate = validateStudentImportRow(
      {
        register_number: "STU-1001",
        student_name: "Test Student B",
        official_email: "b@example.com",
      },
      emptyLookup(),
      seenRegisters,
      seenEmails,
    );
    expect(duplicate.status).toBe("INVALID");
    expect(duplicate.errors.join(" ")).toMatch(/duplicate register/i);
  });

  it("IMP-03 unknown programme is a row error and is not written to a profile", () => {
    const result = validateStudentImportRow(
      {
        register_number: "STU-1002",
        student_name: "Test Student C",
        official_email: "c@example.com",
        programme: "UNKNOWN_PROG",
        batch: "2024-26",
      },
      emptyLookup(),
      new Set(),
      new Set(),
    );
    expect(result.status).toBe("INVALID");
    expect(result.errors.join(" ")).toMatch(/unknown programme/i);
    expect(result.pendingAcademicMapping?.programmeCode).toBe("UNKNOWN_PROG");
  });

  it("IMP-03 compatible academic columns become pending mapping only", () => {
    const lookup: MasterLookup = {
      ...emptyLookup(),
      programmes: new Map([["mba", { id: "prog-1", name: "Test Programme" }]]),
      batches: new Map([["prog-1:2024-26", { id: "batch-1", programmeId: "prog-1" }]]),
      semesters: new Map([["prog-1:semester 1", { id: "sem-1", programmeId: "prog-1" }]]),
      sections: new Map([["batch-1:sem-1:a", { id: "sec-1", batchId: "batch-1", semesterId: "sem-1" }]]),
    };
    const result = validateStudentImportRow(
      {
        register_number: "STU-1003",
        student_name: "Test Student D",
        official_email: "d@example.com",
        programme: "MBA",
        batch: "2024-26",
        semester: "Semester 1",
        section: "A",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(result.status).toBe("VALID");
    expect(result.pendingAcademicMapping?.programmeId).toBe("prog-1");
    expect(result.pendingAcademicMapping?.sectionId).toBe("sec-1");
    expect(result.identity).not.toHaveProperty("programmeId");
  });

  it("IMP-04 invalid rows stay visible with errors", () => {
    const result = validateStudentImportRow(
      {
        register_number: "",
        student_name: "",
        official_email: "bad",
      },
      emptyLookup(),
      new Set(),
      new Set(),
    );
    expect(result.status).toBe("INVALID");
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("IMP-05 confirming a completed job is a no-op", () => {
    expect(importConfirmMode("COMPLETED")).toBe("NOOP");
    expect(importConfirmMode("PREVIEWED")).toBe("PROCESS");
    expect(importConfirmMode("IMPORTING")).toBe("PROCESS");
    expect(importConfirmMode("UPLOADED")).toBe("REJECT");
  });

  it("IMP-06 duplicate faculty employee ID is reported", () => {
    const seenEmployees = new Set<string>();
    const seenEmails = new Set<string>();
    validateFacultyImportRow(
      {
        employee_id: "EMP-1",
        faculty_name: "Faculty A",
        official_email: "fa@example.com",
      },
      seenEmployees,
      seenEmails,
    );
    const duplicate = validateFacultyImportRow(
      {
        employee_id: "EMP-1",
        faculty_name: "Faculty B",
        official_email: "fb@example.com",
      },
      seenEmployees,
      seenEmails,
    );
    expect(duplicate.status).toBe("INVALID");
    expect(duplicate.errors.join(" ")).toMatch(/duplicate employee/i);
  });

  it("IMP-08 formula-injection content is escaped in error exports", () => {
    const csv = buildImportErrorCsv([
      {
        rowNumber: 2,
        status: "INVALID",
        identifier: "=HYPERLINK(1)",
        name: "+cmd",
        email: "-2+3",
        errors: ["@SUM(A1)"],
      },
    ]);
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("'+cmd");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("'@SUM(A1)");
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
  });

  it("SEC-01 password-like columns are stripped from stored import payloads", () => {
    const sanitized = sanitizeImportRaw({
      register_number: "STU-1",
      password: "welcome123",
      official_email: "a@example.com",
    });
    expect(sanitized.password).toBeUndefined();
    expect(sanitized.register_number).toBe("STU-1");
    expect(hasPasswordLikeKey({ password: "x" })).toBe(true);
  });

  it("parses CSV headers used by student import", () => {
    const rows = parseCsv(
      "Register Number,Student Name,Official Email,Status\nSTU-9,Test Student,test@example.com,ACTIVE",
    );
    expect(rows[0]?.register_number).toBe("STU-9");
    expect(rows[0]?.student_name).toBe("Test Student");
  });
});
