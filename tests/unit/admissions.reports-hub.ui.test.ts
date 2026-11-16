import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/reports-workspace.tsx");
const filters = read("src/lib/admissions/reporting-filters.ts");
const filterPanel = read("src/components/admissions/reports-filter-panel.tsx");
const exportRoute = read("src/app/(protected)/admissions/reports/export/route.ts");
const pdf = read("src/server/services/admissions/reporting/export-pdf.ts");

describe("admissions premium reports hub", () => {
  it("uses a compact report picker and unified export menu", () => {
    expect(workspace).toContain("Report categories");
    expect(workspace).toContain("Pipeline");
    expect(workspace).toContain("Performance");
    expect(workspace).toContain("Activity");
    expect(workspace).toContain("Operations");
    expect(workspace).toContain("ExportMenu");
    expect(workspace).toContain("Download PDF");
    expect(workspace).toContain("Download Excel");
    expect(workspace).toContain("window.print()");
    expect(workspace).toContain("AdmissionsDrawer");
    expect(workspace).toContain("FunnelBars");
    expect(workspace).toContain("Admissions Reports");
    expect(workspace).not.toMatch(/"1\. Funnel"/);
  });

  it("supports Yesterday and multi-select programme/counsellor filters", () => {
    expect(filters).toContain('"YESTERDAY"');
    expect(filters).toContain("programmeIds");
    expect(filters).toContain("counsellorUserIds");
    expect(filters).toContain("resolveProgrammeFilterIds");
    expect(filterPanel).toContain("AdmissionsFilterMultiSelect");
  });

  it("exports PDF, multi-sheet XLSX and CSV from the same report service", () => {
    expect(exportRoute).toContain('format === "pdf"');
    expect(exportRoute).toContain("buildAdmissionsReportPdf");
    expect(exportRoute).toContain("Summary");
    expect(exportRoute).toContain("Details");
    expect(exportRoute).toContain("getAdmissionsReport");
    expect(exportRoute).toContain("exportAdmissionsReportCsv");
    expect(pdf).toContain("ISSM Admissions");
    expect(pdf).toContain("Page");
  });
});
