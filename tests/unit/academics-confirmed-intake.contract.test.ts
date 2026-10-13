import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261013180000_academics_confirmed_intake_allocation.sql",
);
const admissions = read("src/server/services/admissions/student-handover.ts");
const academics = read("src/server/services/academic-mapping/admissions-handover.ts");
const workspace = read(
  "src/components/academic/academics-admissions-handover-workspace.tsx",
);

function functionBody(sql: string, name: string) {
  const start = sql.indexOf(`function public.${name}`);
  if (start < 0) throw new Error(`missing ${name}`);
  const next = sql.indexOf("\ncreate or replace function ", start + 10);
  return sql.slice(start, next < 0 ? undefined : next);
}

describe("confirmed admissions intake", () => {
  it("stops Admissions from activating a student", () => {
    const body = functionBody(migration, "finalize_admission_student_handover");
    expect(body).toContain("status = 'COMPLETED'");
    expect(body).toContain(
      "Academic batch, semester, section, and student activation are completed by Academics",
    );
    expect(body).not.toContain("_finalize_admission_student_handover_core");
    expect(admissions).toContain("completed by Academics");
    expect(admissions).not.toContain("finalize_admission_student_handover");
  });

  it("requires Academics to choose batch, semester, and section", () => {
    const body = functionBody(migration, "academics_finalize_admission_student_handover");
    expect(body).toContain("p_batch_id");
    expect(body).toContain("p_semester_id");
    expect(body).toContain("p_section_id");
    expect(body).toContain("Select an academic batch, semester, and section");
    expect(body).not.toContain("Semester 1");
    expect(migration).toContain("University is not set");
    expect(migration).toContain("Academic batch belongs to a different awarding university");
    expect(migration).not.toMatch(/Alagappa|Malaysia/i);
    expect(academics).toContain("p_batch_id: batchId");
    expect(academics).toContain("p_semester_id: semesterId");
    expect(academics).toContain("p_section_id: callerSectionId");
    expect(academics).toContain("resolveUnlinkedStudentIdentity");
    expect(academics).toContain("academics_flag_admission_identity_conflict");
    expect(academics).not.toContain("deleteUser");
  });

  it("keeps fetch as a read of confirmed admissions", () => {
    const fix = read(
      "supabase/migrations/20261013190000_academics_intake_list_detail_fix.sql",
    ).replace(/\r\n/g, "\n");
    const marker = "function public.academics_list_admission_handovers(";
    const start = fix.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const list = fix.slice(start, fix.indexOf("\ncreate or replace function ", start + 20));
    expect(list).toContain("c.status = 'CONFIRMED'");
    expect(list).toContain("p.name");
    expect(list).toContain("o.code");
    expect(list).not.toContain("o.name");
    expect(list).not.toMatch(/\binsert\b|\bupdate\b|\bdelete\b/i);
    expect(fix).not.toContain("o.name");
    expect(fix).not.toContain("Admissions identity resolution is required");
    expect(workspace).toContain("Fetch Confirmed Students");
    expect(workspace).toContain("router.refresh()");
    expect(workspace).toContain("Enrol & Activate");
    expect(workspace).toContain("University Not Set");
  });

  it("does not require an academic mapping before a confirmed admission is pending intake", () => {
    const status = functionBody(migration, "academics_admission_handover_workspace_status");
    expect(status).not.toContain("p_mapping_present, false");
    expect(status).toContain("then 'READY'");
  });
});
