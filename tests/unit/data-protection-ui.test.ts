import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const ui = read("src/components/super-admin/data-protection/ui.tsx");
const workspace = read("src/components/super-admin/data-protection-trash-workspace.tsx");

describe("data protection shared UI", () => {
  it("exposes empty state, summary strip, and field primitives for Trash and Requests", () => {
    expect(ui).toContain("export function DataProtectionEmptyState");
    expect(ui).toContain("export function DataProtectionSummaryStrip");
    expect(ui).toContain("export function DataProtectionToolbar");
    expect(ui).toContain("MetricCard");
    expect(ui).toContain("compact");
  });

  it("keeps Search and Recovery filter visible and moves advanced filters into a popup", () => {
    expect(workspace).toContain("DataTableSearch");
    expect(workspace).toContain('label="Search trash"');
    expect(workspace).toContain("TableHeaderFilter");
    expect(workspace).toContain('label="Recovery"');
    expect(workspace).toContain("recoveryFilterOptions");
    expect(workspace).toContain("Filters (");
    expect(workspace).toContain("Apply");
    expect(workspace).toContain("Reset");
    expect(workspace).toContain("Clear All");
    expect(workspace).toContain("activeFilterCount");
    expect(workspace).not.toContain("dp-trash-status");
  });

  it("adds centralized module navigation and coverage documentation without fake action tabs", () => {
    expect(workspace).toContain('role="tablist"');
    expect(workspace).toContain('(["ALL", "ADMISSIONS"]');
    expect(workspace).toContain("trashModuleLabel(module)");
    expect(workspace).toContain("Coverage notes");
    expect(workspace).toContain("Recoverable now");
    expect(workspace).toContain("Not actionable in this release");
    expect(workspace).not.toContain("demo lead");
    expect(workspace).not.toContain("sample data");
    expect(workspace).not.toContain('updateParams({ module: "ACADEMICS" })');
    expect(workspace).not.toContain('updateParams({ module: "PLACEMENTS" })');
  });

  it("shows centralized table columns and does not invent campus filtering for Admissions leads", () => {
    expect(workspace).toContain("Reference");
    expect(workspace).toContain("Type");
    expect(workspace).toContain("Module");
    expect(workspace).toContain("Recovery");
    expect(workspace).toContain("Not stored on Admissions leads");
    expect(workspace).toContain("Campus filtering is not available");
    expect(workspace).toContain('label="Campus"');
    expect(workspace).toContain("Not stored on this lead");
    expect(workspace).not.toContain("p_campus_id");
  });

  it("shows a professional empty state without fake rows", () => {
    expect(workspace).toContain("No deleted records");
    expect(workspace).toContain("There are currently no deleted records in supported trash.");
    expect(workspace).toContain("Permanent deletion, document recovery, and automated purge are out of scope");
  });
});
