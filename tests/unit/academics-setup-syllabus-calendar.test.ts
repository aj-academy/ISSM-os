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

  it("includes syllabus migration with admin write policies", () => {
    const migration = read("supabase/migrations/20261008120000_academics_subject_syllabi.sql");
    expect(migration).toContain("academic_subject_syllabi");
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("academic_subject_syllabi_select_admin_or_coordinator");
    expect(migration).toContain("academic_subject_syllabi_insert_admin_or_coordinator");
    expect(migration).toContain("academic_subject_syllabi_update_admin_or_coordinator");
    expect(migration).toContain("academic_subject_syllabi_select_faculty_linked");
    expect(migration).toContain("academic_subject_syllabi_select_student_enrolled");
    expect(migration).toContain("academic_subject_syllabi_write_super_admin");
    const selectBlock = migration.slice(
      migration.indexOf("academic_subject_syllabi_select_admin_or_coordinator"),
      migration.indexOf("academic_subject_syllabi_insert_admin_or_coordinator"),
    );
    const insertBlock = migration.slice(
      migration.indexOf("academic_subject_syllabi_insert_admin_or_coordinator"),
      migration.indexOf("academic_subject_syllabi_update_admin_or_coordinator"),
    );
    const updateBlock = migration.slice(
      migration.indexOf("academic_subject_syllabi_update_admin_or_coordinator"),
      migration.indexOf("academic_subject_syllabi_select_faculty_linked"),
    );
    const adminPredicate = "public.is_super_admin() or public.is_faculty_coordinator()";
    expect(selectBlock).toContain(adminPredicate);
    expect(insertBlock).toContain("for insert");
    expect(insertBlock).toContain(adminPredicate);
    expect(updateBlock).toContain("for update");
    expect(updateBlock).toContain(adminPredicate);
    expect(updateBlock.match(new RegExp(adminPredicate.replace(/[()]/g, "\\$&"), "g"))?.length ?? 0).toBeGreaterThanOrEqual(2);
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
