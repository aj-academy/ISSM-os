import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/admission-confirmations.ts");
const masters = read("supabase/migrations/20260912160000_academic_masters.sql");

describe("confirmation list select academic mapping contract", () => {
  it("documents that semesters have no code column", () => {
    const semesterBlock = masters.slice(
      masters.indexOf("create table public.semesters"),
      masters.indexOf("create table public.sections"),
    );
    expect(semesterBlock).toContain("name text not null");
    expect(semesterBlock).toContain("sequence_no integer not null");
    expect(semesterBlock).not.toMatch(/^\s*code\s+text/m);
  });

  it("does not reintroduce PostgREST-invalid semester code embeds", () => {
    const selectStart = service.indexOf("const CONFIRMATION_LIST_SELECT");
    const selectEnd = service.indexOf("`;", selectStart);
    const select = service.slice(selectStart, selectEnd);
    expect(select).toContain("admission_student_handovers!");
    expect(select).toContain("completed_at");
    expect(select).toContain("academic_batch_id");
    expect(select).toContain("academic_semester_id");
    expect(select).toContain("academic_section_id");
    expect(select).not.toContain("batches!");
    expect(select).not.toContain("semesters!");
    expect(select).not.toContain("sections!");
  });

  it("requires all three academic placement IDs before showing Mapped", () => {
    expect(service).toContain("return \"Mapped\"");
    expect(service).toMatch(
      /handover\.academic_batch_id &&\s*handover\.academic_semester_id &&\s*handover\.academic_section_id/,
    );
  });
});
