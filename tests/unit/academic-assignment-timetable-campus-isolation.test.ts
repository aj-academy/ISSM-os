import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261014210000_academic_assignment_timetable_campus_isolation.sql",
  ),
  "utf8",
);

function policyBody(name: string) {
  const marker = `policy ${name}`;
  const start = migration.indexOf(marker);
  if (start < 0) throw new Error(`Missing policy ${name}`);
  const next = migration.indexOf("drop policy", start + marker.length);
  const comment = migration.indexOf("comment on policy", start + marker.length);
  const end = [next, comment].filter((index) => index >= 0).sort((a, b) => a - b)[0];
  return migration.slice(start, end ?? undefined);
}

describe("academic assignment and timetable campus isolation", () => {
  it("scopes every academics-admin branch to the section campus", () => {
    const names = [
      "faculty_assignments_select",
      "faculty_assignments_insert",
      "faculty_assignments_update",
      "timetable_entries_select",
      "timetable_entries_insert",
      "timetable_entries_update",
    ];
    for (const name of names) {
      const body = policyBody(name);
      expect(body).toContain("public.is_academic_admin()");
      expect(body).toContain("public.academic_enrolment_section_campus_visible(");
      expect(body).not.toContain("from public.sections");
    }
    expect(migration).not.toMatch(/add column/i);
    expect(migration).not.toContain("faculty_profiles");
    expect(migration).not.toContain("student_profiles");
  });

  it("keeps coordinator, faculty, and student access beside the campus branch", () => {
    const assignment = policyBody("faculty_assignments_select");
    expect(assignment).toContain("public.current_faculty_profile_id()");
    expect(assignment).toContain("public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)");
    const timetable = policyBody("timetable_entries_select");
    expect(timetable).toContain("public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)");
    expect(timetable).toContain("a.faculty_profile_id = public.current_faculty_profile_id()");
    expect(timetable).toContain("public.student_can_see_timetable_assignment(faculty_assignment_id)");
    expect(timetable).toContain("status = 'PUBLISHED'");
  });

  it("derives timetable campus through the faculty assignment section", () => {
    const timetable = policyBody("timetable_entries_select");
    expect(timetable).toContain("from public.faculty_assignments assignment");
    expect(timetable).toContain("assignment.id = faculty_assignment_id");
    expect(timetable).toContain("public.academic_enrolment_section_campus_visible((");
    expect(timetable).not.toContain("timetable_entries.section_id");
    const assignment = policyBody("faculty_assignments_select");
    expect(assignment).toContain("public.academic_enrolment_section_campus_visible(section_id)");
  });

  it("replaces the broad policies instead of adding a second permissive policy", () => {
    expect(migration).toContain("drop policy if exists faculty_assignments_select");
    expect(migration).toContain("drop policy if exists timetable_entries_select");
    expect(migration).toContain("drop policy if exists faculty_assignments_insert");
    expect(migration).toContain("drop policy if exists timetable_entries_update");
    expect(migration.match(/create policy faculty_assignments_select/g)).toHaveLength(1);
    expect(migration.match(/create policy timetable_entries_select/g)).toHaveLength(1);
  });
});
