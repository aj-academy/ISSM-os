import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const modalPath = path.resolve(
  process.cwd(),
  "src/components/academic/transfer-campus-modal.tsx",
);
const panelPath = path.resolve(
  process.cwd(),
  "src/components/admissions/admission-transfer-panel.tsx",
);

const WARNING =
  "Changing campus moves the student's CURRENT operational ownership. Historical attendance, marks and admission records remain unchanged.";

function read(filePath: string) {
  return readFileSync(filePath, "utf8");
}

const modal = read(modalPath);
const panel = read(panelPath);
const sources = `${modal}\n${panel}`;

describe("campus transfer initiate UI contract", () => {
  it("shows the operational-ownership warning", () => {
    expect(sources).toContain(WARNING);
  });

  it("submits only the initiate payload through transferStudentCampusAction", () => {
    expect(modal).toContain("transferStudentCampusAction");
    expect(modal).toMatch(
      /transferStudentCampusAction\(\s*\{[\s\S]*studentProfileId[\s\S]*toCampusId[\s\S]*effectiveOn[\s\S]*reason[\s\S]*note[\s\S]*\}\s*\)/,
    );
    expect(modal).not.toContain("fromCampusId");
    expect(modal).not.toContain("from_campus_id");
    expect(modal).not.toContain("sectionId");
    expect(modal).not.toContain("houseId");
    expect(modal).not.toContain("institutionId");
    expect(modal).not.toContain("institution_id");
    expect(sources).not.toContain("completeStudentCampusTransferAction");
  });

  it("displays the admission campus snapshot and does not update confirmation campus fields", () => {
    expect(panel).toContain("snapshot_campus_name");
    expect(panel).toContain("snapshot_campus_code");
    expect(panel).toContain("confirmationCampusSnapshotLabel");
    expect(panel).not.toContain("admission_applications");
    expect(panel).not.toMatch(/admission_confirmations/);
    expect(panel).not.toMatch(/\.update\s*\(/);
    expect(modal).not.toMatch(/\.update\s*\(/);
    expect(sources).not.toMatch(/campus_id\s*[:=]/);
  });

  it("reads transfer history and does not offer cancel", () => {
    expect(panel).toContain("listStudentCampusTransferHistory");
    expect(sources).not.toMatch(/cancelStudentCampusTransfer|cancel_student_campus_transfer/i);
    expect(sources).not.toMatch(/>\s*Cancel(?:\s+transfer)?\s*</i);
    expect(modal).not.toMatch(/<Button[^>]*>[\s\S]*Cancel/);
    expect(panel).not.toMatch(/<Button[^>]*>[\s\S]*Cancel/);
  });
});
