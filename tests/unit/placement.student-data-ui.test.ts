import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const page = read("src/app/(protected)/placements/student-data/page.tsx");
const layout = read("src/app/(protected)/placements/layout.tsx");
const students = read("src/app/(protected)/placements/students/page.tsx");
const moduleLinks = read("src/lib/navigation/module-links.ts");
const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
const landing = read("src/components/placement/placement-operations-landing.tsx");
const service = read("src/server/services/placement/student-dataset.ts");
const owned = read("supabase/migrations/20261003200000_placement_owned_students.sql");

describe("placement student data experience", () => {
  it("keeps Student Data separate from drive Students", () => {
    expect(layout).toContain("DashboardShell");
    expect(layout).toContain('title="Placements"');
    expect(page).not.toContain("DashboardShell");
    expect(page).toContain("PlacementStudentDataWorkspace");
    expect(page).not.toContain("PlacementOperationsLanding");
    expect(students).toContain("PlacementOperationsLanding");
    expect(students).not.toContain("PlacementStudentDataWorkspace");
    expect(moduleLinks).not.toContain("placement-students");
    expect(moduleLinks).toContain("placement-student-data");
    expect(moduleLinks).toContain("PLACEMENTS_DRIVES");
    expect(landing).toContain("Company");
    expect(landing).toContain("Drive");
    expect(workspace).not.toContain("Select Company");
    expect(workspace).not.toContain("Candidate Pool");
  });

  it("hides backend language and keeps the upload workflow in a dialog", () => {
    expect(workspace).toContain("Bulk Upload Students");
    expect(workspace).toContain("All columns recognized");
    expect(workspace).toContain("Change Mapping");
    expect(workspace).toContain("Import Students");
    expect(workspace).toContain("Importing...");
    expect(workspace).toContain("View details for");
    expect(workspace).toContain("Save Student");
    expect(workspace).toContain("Save Changes");
    expect(workspace).toContain("Discard changes?");
    expect(workspace).toContain("Semester 3");
    expect(workspace).not.toContain("No matching student");
    expect(workspace).toContain("Search Existing Student");
    expect(workspace).toContain("More Filters");
    expect(workspace).toContain("Manage Mentors");
    expect(workspace).toContain("Export Selected");
    expect(workspace).toContain("Delete Selected");
    expect(workspace).not.toContain("Assign Campus");
    expect(workspace).not.toContain("Assign House");
    expect(workspace).not.toContain("Assign Mentor");
    expect(workspace).toContain('className="sr-only"');
    for (const term of [
      "student_profiles",
      "institution_id",
      "provenance",
      "canonical",
      "RLS",
      "RPC",
    ]) {
      expect(workspace.toLowerCase()).not.toContain(term.toLowerCase());
    }
  });

  it("renders every Student Data table through IssmDataTable inside the placements directory", () => {
    expect(workspace).toContain('from "@/components/datatable/issm-data-table"');
    expect(workspace).not.toContain("PlacementTable");
    expect((workspace.match(/<IssmDataTable/g) ?? []).length).toBe(3);
    expect((workspace.match(/className="issm-placements-directory"/g) ?? []).length).toBe(3);
    expect(workspace).toContain('tableId="placement-student-data"');
    expect(workspace).toContain('tableId="placement-mentors"');
    expect(workspace).toContain('tableId="placement-student-import-preview"');
    expect(workspace).toContain("defaultPageSize={PAGE_SIZE}");
  });

  it("persists unmatched uploads without writing academic students", () => {
    expect(service).toContain("insertPlacementOwned");
    expect(service).toContain("persistPlacementStudent");
    expect(service).not.toContain('status !== "MATCHED"');
    expect(owned).toContain("alter column student_id drop not null");
    expect(owned).toContain("full_name");
    expect(owned).toContain("student_id is null");
    expect(owned).not.toContain("insert into public.student_profiles");
  });
});
