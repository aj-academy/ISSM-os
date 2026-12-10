import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics Action column icon standardization", () => {
  const iconAction = read("src/components/academic/academic-icon-action.tsx");

  it("exposes canonical Lucide icons for Edit, View, Delete, Enable and Disable", () => {
    expect(iconAction).toContain("edit: Pencil");
    expect(iconAction).toContain("view: Eye");
    expect(iconAction).toContain("delete: Trash2");
    expect(iconAction).toContain("enable: UserCheck");
    expect(iconAction).toContain("disable: UserX");
    expect(iconAction).toContain("h-4 w-4");
    expect(iconAction).toContain('aria-label={label}');
    expect(iconAction).toContain("title={label}");
  });

  it("applies semantic tones for Edit (blue), Delete (destructive), Enable (green) and Disable (orange)", () => {
    expect(iconAction).toContain("--issm-info");
    expect(iconAction).toContain('tone === "delete"');
    expect(iconAction).toContain("text-emerald-700");
    expect(iconAction).toContain("text-amber-700");
  });

  const textActionSurfaces = [
    "src/components/academic/academics-team-workspace.tsx",
    "src/components/academic/mentors-panel.tsx",
    "src/components/academic/campus-transfer-queue.tsx",
    "src/components/academic/academics-admissions-handover-workspace.tsx",
    "src/components/academic/student-academic-record-view.tsx",
    "src/components/attendance/attendance-desk-data-tables.tsx",
    "src/components/attendance/faculty-attendance-marking-workspace.tsx",
    "src/components/academic-marks/marks-hub-view.tsx",
    "src/components/academics/desk/faculty-classes-desk-table.tsx",
    "src/components/academics/desk/coordinator-enrolments-desk.tsx",
  ];

  it("converts previously text-based Academics Action columns to AcademicIconAction/Link", () => {
    for (const file of textActionSurfaces) {
      const src = read(file);
      expect(src, file).toMatch(/AcademicIcon(Action|Link|Actions)/);
      expect(src, file).not.toMatch(/>\s*Edit\s*</);
      expect(src, file).not.toMatch(/>\s*Delete\s*</);
      expect(src, file).not.toMatch(/>\s*Enable\s*</);
      expect(src, file).not.toMatch(/>\s*Disable\s*</);
      expect(src, file).not.toMatch(/>\s*Approve\s*</);
      expect(src, file).not.toMatch(/>\s*Reject\s*</);
      expect(src, file).not.toMatch(/>\s*View Details\s*</);
      expect(src, file).not.toMatch(/>\s*Change mentor\s*</);
      expect(src, file).not.toMatch(/>\s*Request Correction\s*</);
      expect(src, file).not.toMatch(/>\s*View \/ Download\s*</);
    }
  });

  it("converts timetable pending allocation row actions to icons while preserving dialog text CTAs", () => {
    const src = read("src/components/timetable/manager-workspace.tsx");
    expect(src).toContain("AcademicIconAction");
    expect(src).toContain('data-action="EDIT"');
    expect(src).toContain('data-action="REMOVE"');
    expect(src).toContain("Remove pending allocation");
  });

  it("preserves Academics Team View + dynamic Enable/Disable icon contract from PR #408", () => {
    const team = read("src/components/academic/academics-team-workspace.tsx");
    expect(team).toContain('data-action="EDIT"');
    expect(team).toContain('data-action="VIEW"');
    expect(team).toContain('data-action="DELETE"');
    expect(team).toContain('icon={row.statusAction === "DISABLE" ? "disable" : "enable"}');
    expect(team).toContain("setViewMember");
  });
});
