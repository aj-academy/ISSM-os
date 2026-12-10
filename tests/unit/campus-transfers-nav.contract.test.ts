import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(relative: string) {
  return readFileSync(path.join(root, relative), "utf8");
}

describe("campus transfers nav", () => {
  const nav = read("src/components/academic/students-section-nav.tsx");
  const page = read("src/app/(protected)/academics/admin/students/transfers/page.tsx");
  const modal = read("src/components/academic/campus-transfer-setup-modal.tsx");
  const queue = read("src/components/academic/campus-transfer-queue.tsx");
  const surface = `${page}\n${modal}\n${queue}`;

  it("adds a Campus Transfers tab between Confirmed Admissions Intake and Import Students", () => {
    expect(nav).toContain('"/academics/admin/students/transfers"');
    expect(nav).toContain('label: "Campus Transfers"');
    const handover = nav.indexOf('label: "Confirmed Admissions Intake"');
    const transfers = nav.indexOf('label: "Campus Transfers"');
    const bulkImport = nav.indexOf('label: "Import Students"');
    expect(transfers).toBeGreaterThan(handover);
    expect(bulkImport).toBeGreaterThan(transfers);
  });

  it("sets up the new campus without a cancel transfer action", () => {
    expect(queue).toContain("AcademicIconLink");
    expect(queue).toContain('data-action="VIEW"');
    expect(queue).toContain("AcademicIconAction");
    expect(queue).toContain('data-action="SETUP"');
    expect(queue).toContain("Set up");
    expect(queue).toContain("in new campus");
    expect(surface).toContain("completeStudentCampusTransferAction");
    expect(page).toContain("listReadyCampusTransfers");
    expect(page).toContain("getCampusTransferSetup");
    expect(modal).toContain('size="xl"');
    expect(modal).toContain("Not assigned");
    expect(surface).not.toMatch(/Cancel transfer/i);
    expect(surface).not.toContain("CANCELLED");
  });
});
