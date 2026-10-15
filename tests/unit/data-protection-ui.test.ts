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

  it("keeps Search and Status visible and moves advanced filters into a popup", () => {
    expect(workspace).toContain("dp-trash-search");
    expect(workspace).toContain("dp-trash-status");
    expect(workspace).toContain("Filters (");
    expect(workspace).toContain("Apply");
    expect(workspace).toContain("Reset");
    expect(workspace).toContain("Clear All");
    expect(workspace).toContain("activeFilterCount");
    expect(workspace).not.toMatch(/option value="ALL">All institutions[\s\S]*dp-trash-status/);
  });

  it("does not invent campus filtering for Admissions leads", () => {
    expect(workspace).toContain("Campus is not stored on these records");
    expect(workspace).toContain("Campus filtering is not available");
    expect(workspace).toContain('label="Campus"');
    expect(workspace).toContain("Not stored on this lead");
    expect(workspace).not.toContain("p_campus_id");
    expect(workspace).not.toContain("dp-filter-campus");
  });

  it("shows a professional empty state without fake rows", () => {
    expect(workspace).toContain("No deleted records");
    expect(workspace).toContain("There are currently no soft-deleted Admissions leads");
    expect(workspace).not.toContain("demo lead");
    expect(workspace).not.toContain("sample data");
  });
});
