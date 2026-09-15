import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase5 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql"),
  "utf8",
);
const older = [
  "supabase/migrations/20260912100000_phase02_foundation.sql",
  "supabase/migrations/20260912160000_academic_masters.sql",
  "supabase/migrations/20260912180000_student_faculty_management.sql",
].map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"));

describe("Phase 5 enrolment and assignment migration", () => {
  it("ENR-03 enforces one ACTIVE enrolment per student", () => {
    expect(phase5).toContain("student_academic_enrolments_one_active_uidx");
    expect(phase5).toContain("where status = 'ACTIVE'");
  });

  it("does not add current_* columns to student_profiles", () => {
    expect(phase5).not.toMatch(/alter table public\.student_profiles[\s\S]*current_/);
  });

  it("uses ON DELETE RESTRICT and no CASCADE on mapping tables", () => {
    expect(phase5).toContain("create table public.student_academic_enrolments");
    expect(phase5).toContain("create table public.faculty_assignments");
    expect(phase5).not.toMatch(/student_academic_enrolments[\s\S]*on delete cascade/i);
    expect(phase5).not.toMatch(/faculty_assignments[\s\S]*on delete cascade/i);
  });

  it("MAP-02 prevents exact duplicate ACTIVE assignments", () => {
    expect(phase5).toContain("faculty_assignments_active_duplicate_uidx");
  });

  it("includes atomic progression and scoped helpers", () => {
    expect(phase5).toContain("progress_student_enrolment");
    expect(phase5).toContain("security invoker");
    expect(phase5).toContain("coordinator_has_scope");
    expect(phase5).toContain("faculty_can_access_student");
    expect(phase5).toContain("set search_path = public");
  });

  it("enables and forces RLS without DELETE grants", () => {
    expect(phase5).toContain("alter table public.student_academic_enrolments force row level security");
    expect(phase5).toContain("alter table public.faculty_assignments force row level security");
    expect(phase5).not.toMatch(/grant delete on table public\.student_academic_enrolments/i);
    expect(phase5).not.toMatch(/grant delete on table public\.faculty_assignments/i);
  });

  it("does not modify older migrations", () => {
    expect(older[0]).toContain("handle_new_auth_user");
    expect(older[1]).toContain("create table public.programmes");
    expect(older[2]).toContain("create table public.student_profiles");
    expect(older[2]).not.toContain("create table public.student_academic_enrolments");
  });
});
