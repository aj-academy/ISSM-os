import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions lead management UX upgrade contracts", () => {
  const workspace = read("src/components/admissions/leads-workspace.tsx");
  const newLead = read("src/components/admissions/new-lead-modal.tsx");
  const assign = read("src/components/admissions/lead-assign-dialog.tsx");
  const modal = read("src/components/admissions/ui/modal.tsx");
  const imports = read("src/components/admissions/lead-imports-workspace.tsx");
  const importDetail = read("src/components/admissions/lead-import-batch-detail.tsx");
  const work = read("src/components/admissions/crm-work-queue-workspace.tsx");
  const calls = read("src/components/admissions/calls-workspace.tsx");
  const access = read("src/lib/admissions/access.ts");

  it("uses an accessible modal for new lead and assignment", () => {
    expect(modal).toContain('role="dialog"');
    expect(modal).toContain("aria-modal");
    expect(modal).toContain("Escape");
    expect(modal).toContain("sm:rounded-[2px]");
    expect(modal).toContain('"xl"');
    expect(newLead).toContain("AdmissionsModal");
    expect(newLead).toContain("AdmissionsAlertDialog");
    expect(assign).toContain("AdmissionsModal");
  });

  it("keeps assignment gated to lead-ops managers in the command desk", () => {
    expect(workspace).toContain("canManageLeadOps");
    expect(workspace).toContain("Assign");
    expect(workspace).toContain("selectedLeadIds");
    expect(access).toContain("canManageAdmissionsLeadOps");
    expect(access).toMatch(/cannot reassign|Only an Admissions Manager|lead-ops/i);
  });

  it("compact queue bar with summary badges", () => {
    expect(workspace).toContain("queueCounts");
    expect(workspace).toContain("LeadDeskDateRangeBar");
    expect(workspace).toContain("queueOptions={quickQueues}");
    expect(workspace).toContain("Needs Follow-up");
    expect(workspace).toContain("LeadQueueSummaryCards");
  });

  it("import wizard keeps mapping, validation, and history", () => {
    const stepper = read("src/components/admissions/lead-import-stepper.tsx");
    expect(stepper).toContain("Map columns");
    expect(stepper).toContain("Review");
    expect(imports).toContain("LeadImportStepper");
    expect(imports).toContain("Validate file");
    expect(imports).toContain("Column mapping");
    expect(imports).toContain("Import history");
    expect(imports).toContain("ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES");
    expect(imports).toContain("UNASSIGNED");
    expect(importDetail).toContain("Import complete");
    expect(importDetail).toContain("Import");
    expect(importDetail).toContain("Download error rows");
  });

  it("improves work and calls empty connectivity", () => {
    expect(work).toContain("You're clear for today");
    expect(work).toContain("Open Leads");
    expect(work).toContain("hrefFor({ bucket: bucket.key })");
    expect(work).toContain("No work items match these filters.");
    expect(work).toContain("Filter My Work");
    expect(calls).toContain("No calls have been logged yet");
    expect(calls).toContain("Open Lead Command Desk");
  });
});
