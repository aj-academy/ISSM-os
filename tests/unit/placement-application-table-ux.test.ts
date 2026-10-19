import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const PLACEMENT_OPERATIONAL_LISTS = [
  "src/components/placement/company-workspace.tsx",
  "src/components/placement/drive-workspace.tsx",
  "src/components/placement/registration-workspace.tsx",
  "src/components/placement/eligibility-workspace.tsx",
  "src/components/placement/drive-students-panel.tsx",
  "src/components/placement/attendance-workspace.tsx",
] as const;

const SUPER_ADMIN_DATA_PROTECTION = [
  "src/components/super-admin/platform-storage-workspace.tsx",
  "src/components/super-admin/data-protection-trash-workspace.tsx",
  "src/components/super-admin/data-protection-requests-workspace.tsx",
  "src/components/super-admin/data-protection-documents-workspace.tsx",
] as const;

describe("placement + SA data-protection shared table UX", () => {
  it("operational placement lists use DataTablePagination / Search / header filters", () => {
    for (const file of PLACEMENT_OPERATIONAL_LISTS) {
      const src = read(file);
      expect(src, file).toContain("DataTablePagination");
      expect(src, file).toContain("DataTableSearch");
      expect(src, file).toContain("TableHeaderFilter");
      expect(src, file).not.toContain("PlacementTablePagination");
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
