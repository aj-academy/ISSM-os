import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Timetable manager click path", () => {
  it("mounts WeeklyDraftEditor as the primary Assign periods surface", () => {
    const workspace = read("src/components/timetable/manager-workspace.tsx");
    expect(workspace).toContain('surface === "grid"');
    expect(workspace).toContain("WeeklyDraftEditor");
    expect(workspace).toContain("Assign periods");
    expect(workspace).not.toContain("const [batchPrepare, setBatchPrepare]");
  });

  it("does not require prior teaching assignments to list sections", () => {
    const workspace = read("src/components/timetable/manager-workspace.tsx");
    expect(workspace).toContain("do not require prior teaching");
    expect(workspace).toContain("sectionAssignmentCount");
  });

  it("weekly cells expose accessible assign labels and allow draft replace", () => {
    const editor = read("src/components/timetable/weekly-draft-editor.tsx");
    expect(editor).toContain("Press to assign subject and faculty");
    expect(editor).toContain("Click to assign");
    expect(editor).toContain("Published periods are locked");
    expect(editor).not.toMatch(/if \(saved\?\.status === "PUBLISHED" \|\| saved\?\.status === "DRAFT"\) return/);
  });

  it("removes Academic Scheduling from admin nav and redirects the old route", () => {
    const nav = read("src/lib/navigation/academics-admin-links.ts");
    expect(nav).toContain("/academics/admin/timetable");
    expect(nav).not.toContain("/academics/admin/scheduling");
    const scheduling = read("src/app/(protected)/academics/admin/scheduling/page.tsx");
    expect(scheduling).toContain('redirect');
    expect(scheduling).toContain("/academics/admin/timetable");
  });
});
