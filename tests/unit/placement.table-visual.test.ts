import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const TABLE_FILES = [
  "src/components/placement/company-workspace.tsx",
  "src/components/placement/drive-workspace.tsx",
  "src/components/placement/eligibility-workspace.tsx",
  "src/components/placement/registration-workspace.tsx",
  "src/components/placement/attendance-workspace.tsx",
  "src/components/placement/assessment-workspace.tsx",
  "src/components/placement/selection-stage-workspace.tsx",
] as const;

describe("placement table visual standard", () => {
  it("exposes Placement-owned table helpers aligned to College OS issm-table-wrap", () => {
    const helper = read("src/components/placement/placement-table.tsx");
    expect(helper).toContain("issm-table-wrap scrollbar-hidden");
    expect(helper).toContain("PlacementTablePagination");
    expect(helper).toContain("PLACEMENT_FILTER_SELECT");
    expect(helper).toContain('h-10 rounded-md border border-input');
  });

  it("uses PlacementTable / issm-table-wrap across P1–P7 operational lists", () => {
    for (const file of TABLE_FILES) {
      const src = read(file);
      expect(src, file).toContain("PlacementTable");
      expect(src, file).not.toContain('className="overflow-x-auto"');
    }
  });

  it("does not import Academics people workspace into Placement tables", () => {
    for (const file of TABLE_FILES) {
      const src = read(file);
      expect(src, file).not.toContain("people-workspace");
      expect(src, file).not.toContain("@/components/people");
    }
  });

  it("applies the compact row-action standard to table row buttons", () => {
    const helper = read("src/components/placement/placement-table.tsx");
    expect(helper).toContain("PLACEMENT_ROW_ACTION");
    expect(helper).toContain("h-8 px-2.5 text-xs font-semibold");
    expect(helper).toContain("PLACEMENT_ROW_ACTIONS_CELL");

    const rowActionFiles = [
      "src/components/placement/company-workspace.tsx",
      "src/components/placement/drive-workspace.tsx",
      "src/components/placement/attendance-workspace.tsx",
      "src/components/placement/assessment-workspace.tsx",
      "src/components/placement/selection-stage-workspace.tsx",
    ] as const;
    for (const file of rowActionFiles) {
      expect(read(file), file).toContain("PLACEMENT_ROW_ACTION");
    }
  });
});
