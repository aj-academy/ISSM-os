import { describe, expect, it } from "vitest";
import {
  buildMarksImportTemplateCsv,
  parseMarksImportCsv,
} from "@/lib/academic/marks-file-import";
import { validateProfilePhoneInput, clampIndianMobileDigits } from "@/lib/academic/profile-phone";

describe("marks file import", () => {
  const students = [
    {
      studentProfileId: "11111111-1111-1111-1111-111111111111",
      registerNumber: "MBA001",
      studentName: "Ada",
    },
  ];

  it("builds a template and parses valid PRESENT marks including zero", () => {
    const header = buildMarksImportTemplateCsv({ maximumMarks: 100, students }).split("\n")[0];
    const row = `${students[0]!.studentProfileId},MBA001,Ada,100,0,PRESENT,ok`;
    const preview = parseMarksImportCsv({
      text: `${header}\n${row}`,
      maximumMarks: 100,
      students,
    });
    expect(preview.ok).toBe(true);
    expect(preview.rows[0]?.marksObtained).toBe(0);
    expect(preview.rows[0]?.entryStatus).toBe("PRESENT");
  });

  it("rejects unknown students and duplicates", () => {
    const header = buildMarksImportTemplateCsv({ maximumMarks: 50, students }).split("\n")[0];
    const text = [
      header,
      "99999999-9999-9999-9999-999999999999,OTHER,X,50,10,PRESENT,",
      `${students[0]!.studentProfileId},MBA001,Ada,50,10,PRESENT,`,
      `${students[0]!.studentProfileId},MBA001,Ada,50,12,PRESENT,`,
    ].join("\n");
    const preview = parseMarksImportCsv({ text, maximumMarks: 50, students });
    expect(preview.ok).toBe(false);
    expect(preview.issues.some((i) => i.code === "UNKNOWN_STUDENT")).toBe(true);
    expect(preview.issues.some((i) => i.code === "DUPLICATE")).toBe(true);
  });
});

describe("profile phone", () => {
  it("normalizes Indian 10-digit and preserves international +", () => {
    expect(validateProfilePhoneInput("9876543210").ok).toBe(true);
    expect(validateProfilePhoneInput("9876543210")).toMatchObject({
      value: "+919876543210",
    });
    expect(validateProfilePhoneInput("+14155552671").ok).toBe(true);
    expect(validateProfilePhoneInput("12ab").ok).toBe(false);
    expect(clampIndianMobileDigits("9876543210999")).toBe("9876543210");
  });
});
