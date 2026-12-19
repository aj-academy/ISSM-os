import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

function readSource(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("section faculty allocation load path", () => {
  it("does not load the full section student roster when preparing allocation UI", () => {
    const source = readSource("src/server/services/academic-mapping/section-faculty-allocation.ts");
    expect(source).not.toContain("getSectionClassTeacherDetail");
    expect(source).not.toMatch(/\blistStudentsInSection\s*\(/);
    expect(source).toContain("loadActiveClassTeacher");
    expect(source).toContain("faculty_assignments");
  });

  it("keeps subject-faculty upsert off the full allocation reload path", () => {
    const source = readSource("src/server/services/academic-mapping/section-faculty-allocation.ts");
    expect(source).toMatch(/export async function upsertSectionSubjectFaculty/);
    // Upsert must not call loadSectionFacultyAllocation (stampede on save).
    const upsertBlock = source.slice(source.indexOf("export async function upsertSectionSubjectFaculty"));
    expect(upsertBlock).not.toContain("loadSectionFacultyAllocation(");
    expect(upsertBlock).toContain("assertFacultySelectableForMapping");
    expect(upsertBlock).toContain('error.code === "CONFLICT"');
  });

  it("lists section students with flat enrolments then profile resolve", () => {
    const source = readSource("src/server/services/academic-mapping/campus-setup.ts");
    const fnStart = source.indexOf("export async function listStudentsInSection");
    const fnEnd = source.indexOf("export async function listCampusStudentsForHouseAssign", fnStart);
    const body = source.slice(fnStart, fnEnd === -1 ? undefined : fnEnd);
    expect(body).toContain('.select("id, student_profile_id, created_at")');
    expect(body).not.toContain("student_profiles!inner");
    expect(body).toContain('from("student_profiles")');
  });

  it("guards allocation UI against duplicate confirm submissions", () => {
    const source = readSource("src/components/academic/section-faculty-allocation-fields.tsx");
    expect(source).toContain("setSaving(true)");
    expect(source).toContain("if (saving) return");
    expect(source).toContain("const busy = pending || saving");
  });
});
