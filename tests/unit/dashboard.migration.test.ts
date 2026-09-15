import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase6 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912210000_coordinator_faculty_selector.sql"),
  "utf8",
);
const older = [
  "supabase/migrations/20260912100000_phase02_foundation.sql",
  "supabase/migrations/20260912160000_academic_masters.sql",
  "supabase/migrations/20260912180000_student_faculty_management.sql",
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
].map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"));

describe("Phase 6 dashboard migration", () => {
  it("is a new file and does not rewrite older migrations", () => {
    expect(older[0]).toContain("handle_new_auth_user");
    expect(older[3]).toContain("create table public.student_academic_enrolments");
    expect(older[3]).toContain("faculty_profiles_select_coordinator");
  });

  it("hardens coordinator faculty access and adds invoker dashboard aggregates", () => {
    expect(phase6).toContain("drop policy if exists faculty_profiles_select_coordinator");
    expect(phase6).toContain("security invoker");
    expect(phase6).toContain("super_admin_dashboard_counts");
    expect(phase6).toContain("coordinator_dashboard_counts");
    expect(phase6).toContain("count_active_students_without_enrolment");
  });
});
