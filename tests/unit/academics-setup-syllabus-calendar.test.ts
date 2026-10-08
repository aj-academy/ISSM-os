import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SETUP_NAV_TABS } from "@/types/academic-masters";
import { subjectSyllabusInputSchema } from "@/lib/validation/subject-syllabus";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics setup + syllabus + calendar", () => {
  it("keeps Batch out of Setup nav", () => {
    expect([...SETUP_NAV_TABS]).not.toContain("batches");
  });

  it("shows contextual Setup columns and syllabus action", () => {
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).toContain("Academic Year");
    expect(workspace).toContain("Programme(s)");
    expect(workspace).toContain("Syllabus");
    expect(workspace).toContain("SubjectSyllabusModal");
    expect(workspace).not.toMatch(/schema update/i);
  });

  it("academic year create can link programme via hidden cohort", () => {
    const write = read("src/server/services/academic-masters/write.ts");
    expect(write).toContain("data.programmeId");
    expect(write).toContain('from("batches")');
    const form = read("src/components/academic/master-forms.tsx");
    expect(form).toContain('tab === "academic-years"');
    expect(form).toContain('name="programmeId"');
  });

  it("section form resolves cohort from Programme + Academic Year", () => {
    const form = read("src/components/academic/master-forms.tsx");
    expect(form).toContain("resolvedBatchId");
    expect(form).toContain('name="batchId"');
    expect(form).toContain("Academic year");
  });

  it("validates syllabus units", () => {
    const parsed = subjectSyllabusInputSchema.safeParse({
      subjectId: "11111111-1111-4111-8111-111111111111",
      overview: "Intro",
      units: [
        { unitNumber: 1, title: "Unit 1", topics: ["A", "B"], teachingHours: 6 },
        { unitNumber: 2, title: "Unit 2", topics: ["C"] },
      ],
    });
    expect(parsed.success, JSON.stringify(parsed.success ? {} : parsed.error.format())).toBe(true);
  });

  it("includes syllabus migration", () => {
    const migration = read("supabase/migrations/20261008120000_academics_subject_syllabi.sql");
    expect(migration).toContain("academic_subject_syllabi");
    expect(migration).toContain("enable row level security");
  });

  it("renders weekly calendar grid with time columns", () => {
    const calendar = read("src/components/timetable/week-calendar-grid.tsx");
    expect(calendar).toContain("WeekCalendarGrid");
    expect(calendar).toContain("PX_PER_HOUR");
    expect(calendar).toContain("onEmptySlot");
    const manager = read("src/components/timetable/manager-workspace.tsx");
    expect(manager).toContain("WeekCalendarGrid");
    expect(manager).toContain("History");
    expect(manager).toContain("Previous");
    expect(manager).toContain("Today");
    expect(manager).toContain("Next");
  });
});
