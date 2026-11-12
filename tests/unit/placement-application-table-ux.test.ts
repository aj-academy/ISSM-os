import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const PLACEMENT_OPERATIONAL_LISTS = [
  "src/components/placement/drive-students-panel.tsx",
  "src/components/placement/offers-workspace.tsx",
] as const;

const PLACEMENT_OFFERS_ROSTER_LIST = [
  "src/components/placement/offers-joining-simplified-workspace.tsx",
] as const;

const PLACEMENT_REPORTS_LIST = ["src/components/placement/reports-workspace.tsx"] as const;

const SUPER_ADMIN_DATA_PROTECTION = [
  "src/components/super-admin/platform-storage-workspace.tsx",
  "src/components/super-admin/data-protection-trash-workspace.tsx",
  "src/components/super-admin/data-protection-requests-workspace.tsx",
  "src/components/super-admin/data-protection-documents-workspace.tsx",
] as const;

describe("placement + SA data-protection shared table UX", () => {
  it("company and drive directories use the shared server table", () => {
    for (const file of [
      "src/components/placement/company-workspace.tsx",
      "src/components/placement/drive-workspace.tsx",
      "src/components/placement/registration-workspace.tsx",
      "src/components/placement/eligibility-workspace.tsx",
    ]) {
      const src = read(file);
      expect(src, file).toContain("IssmDataTable");
      expect(src, file).toContain('mode="server"');
      expect(src, file).toContain("issm-placements-directory");
      expect(src, file).not.toContain("DataTablePagination");
      expect(src, file).not.toContain("PlacementTablePagination");
    }
    expect(read("src/server/services/placement/companies.ts")).toContain('.order("id", { ascending: true })');
    expect(read("src/server/services/placement/drives.ts")).toContain('.order("id", { ascending: true })');
    expect(read("src/server/services/placement/registrations.ts")).toContain('.order("id", { ascending: true })');
    expect(read("src/server/services/placement/eligibility.ts")).toContain('.order("id", { ascending: true })');
  });

  it("drive directory uses the shared server table and a stable id tie-break", () => {
    const src = read("src/components/placement/drive-workspace.tsx");
    expect(src).toContain("IssmDataTable");
    expect(src).toContain('mode="server"');
    expect(src).toContain("TableHeaderFilter");
    expect(src).not.toContain("DataTablePagination");
    expect(src).not.toContain("DataTableSearch");
    const service = read("src/server/services/placement/drives.ts");
    expect(service).toContain('.order("id", { ascending: true })');
    expect(service).toContain("query.orderColumn");
  });

  it("attendance roster uses the shared server table and a stable id tie-break", () => {
    const src = read("src/components/placement/attendance-workspace.tsx");
    expect(src).toContain("IssmDataTable");
    expect(src).toContain('mode="server"');
    expect(src).toContain("TableHeaderFilter");
    expect(src).not.toContain("DataTablePagination");
    expect(src).not.toContain("DataTableSearch");
    const service = read("src/server/services/placement/attendance.ts");
    expect(service).toContain('.order("id", { ascending: true })');
    expect(service).toContain('.eq("institution_id", session.user.institution_id)');
  });

  it("drive students, offers, and the offers roster use the shared table", () => {
    for (const file of [...PLACEMENT_OPERATIONAL_LISTS, ...PLACEMENT_OFFERS_ROSTER_LIST]) {
      const src = read(file);
      expect(src, file).toContain("IssmDataTable");
      expect(src, file).toContain("issm-placements-directory");
      expect(src, file).not.toContain("DataTablePagination");
      expect(src, file).not.toContain("PlacementTablePagination");
      expect(src, file).not.toContain("<PlacementTable");
    }
    expect(read("src/components/placement/drive-students-panel.tsx")).toContain("mode=\"server\"");
    expect(read("src/components/placement/offers-workspace.tsx")).toContain("mode=\"server\"");
    expect(read("src/components/placement/offers-joining-simplified-workspace.tsx")).toContain("mode=\"server\"");
    expect(read("src/lib/placement/drive-student-journey.ts")).toContain("prepareDriveStudentRosterPage");
  });

  it("interview, assessment, and selection-stage desks use the shared table", () => {
    for (const file of [
      "src/components/placement/interview-workspace.tsx",
      "src/components/placement/assessment-workspace.tsx",
      "src/components/placement/selection-stage-workspace.tsx",
    ]) {
      const src = read(file);
      expect(src, file).toContain("IssmDataTable");
      expect(src, file).toContain("issm-placements-directory");
      expect(src, file).not.toContain("DataTablePagination");
      expect(src, file).not.toContain("PlacementTablePagination");
      expect(src, file).not.toContain("<PlacementTable");
    }
  });

  it("qualification pool and student-data desks use the shared client table", () => {
    for (const file of [
      "src/components/placement/qualification-candidate-pool.tsx",
      "src/components/placement/placement-student-data-workspace.tsx",
      "src/components/academic/placement-academic-readiness-table.tsx",
    ]) {
      const src = read(file);
      expect(src, file).toContain("IssmDataTable");
      expect(src, file).toContain("issm-placements-directory");
      expect(src, file).not.toContain("DataTablePagination");
      expect(src, file).not.toContain("PlacementTablePagination");
      expect(src, file).not.toContain("<PlacementTable");
    }
  });

  it("reports use the shared server table; filters and export stay in the report filter bar", () => {
    for (const file of PLACEMENT_REPORTS_LIST) {
      const src = read(file);
      expect(src, file).toContain("IssmDataTable");
      expect(src, file).toContain('mode="server"');
      expect(src, file).toContain("issm-placements-directory");
      expect(src, file).not.toContain("DataTablePagination");
      expect(src, file).not.toContain("PlacementTablePagination");
      expect(src, file).not.toContain("<PlacementTable");
      // Export href must not depend on the visible page window.
      expect(src, file).toContain("placementReportExportHref");
    }
  });

  it("super-admin storage + data-protection lists use DataTablePagination", () => {
    for (const file of SUPER_ADMIN_DATA_PROTECTION) {
      const src = read(file);
      expect(src, file).toContain("DataTablePagination");
      expect(src, file).not.toMatch(/>\s*Previous\s*</);
    }
  });

  it("does not touch PostgREST service select strings", () => {
    for (const file of [
      "src/server/services/placement/companies.ts",
      "src/server/services/placement/drives.ts",
      "src/server/services/placement/journey-student-display.ts",
    ]) {
      const src = read(file);
      expect(src).not.toContain("DataTablePagination");
    }
  });
});
