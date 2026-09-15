import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase7 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912230000_timetable.sql"),
  "utf8",
);
const older = [
  "supabase/migrations/20260912100000_phase02_foundation.sql",
  "supabase/migrations/20260912160000_academic_masters.sql",
  "supabase/migrations/20260912180000_student_faculty_management.sql",
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
  "supabase/migrations/20260912210000_coordinator_faculty_selector.sql",
].map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"));

describe("Phase 7 timetable migration", () => {
  it("does not rewrite older migrations", () => {
    expect(older[0]).toContain("handle_new_auth_user");
    expect(older[3]).toContain("create table public.faculty_assignments");
    expect(older[4]).toContain("list_faculty_mapping_options");
    expect(older[3]).not.toContain("create table public.timetable_entries");
  });

  it("creates timetable tables with constraints, indexes, and forced RLS", () => {
    expect(phase7).toContain("create table public.timetable_entries");
    expect(phase7).toContain("create table public.timetable_exceptions");
    expect(phase7).toContain("end_time > start_time");
    expect(phase7).toContain("day_of_week >= 1 and day_of_week <= 7");
    expect(phase7).toContain("alter table public.timetable_entries force row level security");
    expect(phase7).toContain("alter table public.timetable_exceptions force row level security");
    expect(phase7).not.toMatch(/grant delete on table public\.timetable_entries/i);
  });

  it("pins search_path on new SECURITY DEFINER helpers", () => {
    expect(phase7).toContain("student_can_see_timetable_assignment");
    expect(phase7).toContain("timetable_class_labels");
    expect(phase7).toContain("timetable_faculty_is_active_for_assignment");
    expect(phase7).toContain("timetable_recipient_user_ids");
    expect(phase7).toContain("set search_path = public");
  });
});
