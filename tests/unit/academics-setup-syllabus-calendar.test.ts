import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SETUP_NAV_TABS } from "@/types/academic-masters";
import { subjectSyllabusInputSchema } from "@/lib/validation/subject-syllabus";
import {
  PERIOD_MINUTES,
  addMinutesToTime,
  intervalsOverlap,
  periodLabels,
  slotStartFromOffset,
} from "@/lib/timetable/periods";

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
    expect(workspace).toContain("SubjectCreateWizard");
    expect(workspace).toContain("Configured");
    expect(workspace).toContain("Not Set");
    expect(workspace).not.toMatch(/schema update/i);
  });

  it("add subject wizard walks details → syllabus → review", () => {
    const wizard = read("src/components/academic/subject-create-wizard.tsx");
    expect(wizard).toContain("Subject Details");
    expect(wizard).toContain("Syllabus");
    expect(wizard).toContain("Review & Save");
    expect(wizard).toContain("Save Subject");
    expect(wizard).toContain("optional");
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

  it("includes syllabus migration with admin write policies", () => {
    const migration = read("supabase/migrations/20261008120000_academics_subject_syllabi.sql");
    expect(migration).toContain("academic_subject_syllabi");
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("academic_subject_syllabi_select_admin_or_coordinator");
    expect(migration).toContain("academic_subject_syllabi_insert_admin_or_coordinator");
    expect(migration).toContain("academic_subject_syllabi_update_admin_or_coordinator");
    expect(migration).toContain("student_can_read_subject_syllabus");
    expect(migration).toContain("is_academic_admin()");
  });

  it("serializes and reorders syllabus units in validation order", () => {
    const units = [
      { unitNumber: 3, title: "Applications", topics: ["Practical applications"] },
      { unitNumber: 1, title: "Introduction", topics: ["Introduction and fundamentals"] },
      { unitNumber: 2, title: "Advanced Core Concepts", topics: ["Core subject concepts"] },
    ];
    const parsed = subjectSyllabusInputSchema.safeParse({
      subjectId: "11111111-1111-4111-8111-111111111111",
      overview: "Syllabus verification overview",
      units,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.units.map((u) => u.title)).toEqual([
      "Applications",
      "Introduction",
      "Advanced Core Concepts",
    ]);
  });

  it("uses a 45-minute period engine through 6 PM", () => {
    expect(PERIOD_MINUTES).toBe(45);
    expect(addMinutesToTime("09:30", 45)).toBe("10:15");
    expect(addMinutesToTime("17:00", 45)).toBe("17:45");
    expect(addMinutesToTime("17:45", 45)).toBe("18:30");
    const labels = periodLabels(8 * 60, 18 * 60);
    expect(labels[0]).toBe("08:00");
    expect(labels).toContain("17:00");
    expect(labels).toContain("17:45");
    expect(labels.at(-1)).toBe("17:45");
    expect(slotStartFromOffset(0)).toBe("08:00");
    expect(intervalsOverlap("09:30", "10:15", "10:00", "10:45")).toBe(true);
    expect(intervalsOverlap("09:30", "10:15", "10:15", "11:00")).toBe(false);
  });

  it("renders unified calendar workspace without Class lifecycle section", () => {
    const calendar = read("src/components/timetable/week-calendar-grid.tsx");
    expect(calendar).toContain("WeekCalendarGrid");
    expect(calendar).toContain("PERIOD_MINUTES");
    expect(calendar).toContain("onEmptySlot");
    expect(calendar).toContain("PX_PER_PERIOD");
    const manager = read("src/components/timetable/manager-workspace.tsx");
    expect(manager).toContain("WeekCalendarGrid");
    expect(manager).toContain("History");
    expect(manager).toContain("Previous");
    expect(manager).toContain("Today");
    expect(manager).toContain("Next");
    expect(manager).toContain("Reschedule");
    expect(manager).toContain("Cancel class");
    expect(manager).toContain("Edit");
    expect(manager).toContain('"month"');
    expect(manager).toContain("Programme");
    expect(manager).toContain("View Timetable");
    expect(manager).toContain("Select an academic context to view or create the timetable.");
    expect(manager).toContain("Assign Class");
    expect(manager).toContain("softRefresh");
    expect(manager).not.toContain("Class lifecycle");
    const form = read("src/components/timetable/timetable-form.tsx");
    expect(form).toContain("Save Class");
    expect(form).toContain("Select subject");
    expect(form).toContain("Select faculty");
    expect(form).toContain("TimetableEditForm");
  });

  it("scopes manager week fetch by section on the server", () => {
    const resolve = read("src/server/services/timetable/resolve.ts");
    expect(resolve).toContain("resolveManagerWeek");
    expect(resolve).toMatch(/sectionId/);
    expect(resolve).toContain('statuses: ["DRAFT", "PUBLISHED"]');
    const query = read("src/lib/timetable-query.ts");
    expect(query).toContain("parseTimetableContext");
    expect(query).toContain("academicYearId");
  });
});
