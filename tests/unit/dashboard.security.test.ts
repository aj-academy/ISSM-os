import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const phase5 = read("supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql");
const phase6 = read("supabase/migrations/20260912210000_coordinator_faculty_selector.sql");
const selector = read("src/server/services/academic-mapping/faculty-selector.ts");
const assignments = read("src/server/services/academic-mapping/assignments.ts");
const studentDash = read("src/server/services/dashboard/student-dashboard.ts");
const facultyDash = read("src/server/services/dashboard/faculty-dashboard.ts");
const coordinatorDash = read("src/server/services/dashboard/coordinator-dashboard.ts");
const superAdminDash = read("src/server/services/dashboard/super-admin-dashboard.ts");
const studentPage = read("src/app/(protected)/student/page.tsx");
const facultyPage = read("src/app/(protected)/faculty/page.tsx");
const publicEnv = read("src/lib/env/public.ts");

describe("DASH-CO faculty selector hardening", () => {
  it("DASH-CO-06 does not query faculty_profiles from the selector service", () => {
    expect(selector).toContain("list_faculty_mapping_options");
    expect(selector).not.toContain('.from("faculty_profiles")');
  });

  it("drops the institution-wide coordinator faculty_profiles SELECT policy", () => {
    expect(phase6).toContain("drop policy if exists faculty_profiles_select_coordinator");
    expect(phase6).toContain("list_faculty_mapping_options");
    expect(phase6).toContain("faculty_profile_id uuid");
    expect(phase6).not.toContain("phone text");
    expect(phase6).not.toContain("official_email");
  });

  it("assignment create validates faculty through the selector RPC, not a profile dump", () => {
    expect(assignments).toContain("assertFacultySelectableForMapping");
    const createFn =
      assignments.match(
        /export async function createFacultyAssignment[\s\S]*?(?=\nexport async function |\n$)/,
      )?.[0] ?? "";
    expect(createFn.length).toBeGreaterThan(100);
    expect(createFn).toContain("assertFacultySelectableForMapping");
    expect(createFn).not.toContain('.from("faculty_profiles")');
  });
});

describe("dashboard identity isolation", () => {
  it("DASH-STU-02 student dashboard does not accept a studentId argument", () => {
    expect(studentDash).toMatch(/export async function getStudentDashboard\(\)/);
    expect(studentDash).not.toMatch(/getStudentDashboard\([^)]*studentId/);
    expect(studentDash).toContain('requireRole(["STUDENT"])');
    expect(studentDash).toContain("session.user.id");
  });

  it("DASH-FAC-03 faculty dashboard does not accept a facultyId argument", () => {
    expect(facultyDash).toMatch(/export async function getFacultyDashboard\(\)/);
    expect(facultyDash).not.toMatch(/getFacultyDashboard\([^)]*facultyId/);
    expect(facultyDash).toContain('requireRole(["FACULTY"])');
  });

  it("DASH-CO-04 no-scope coordinator does not call aggregate RPC", () => {
    expect(coordinatorDash).toContain("shouldQueryCoordinatorAggregates");
    expect(coordinatorDash).toContain("emptyCoordinatorDashboard");
  });

  it("super admin dashboard requires Super Admin and session institution", () => {
    expect(superAdminDash).toContain("requireAcademicAdmin");
    expect(superAdminDash).toContain("resolveInstitutionId");
  });
});

describe("deferred fake metrics remain forbidden", () => {
  it("student and faculty dashboards do not invent pending/fake KPI labels", () => {
    expect(studentPage).not.toMatch(/Marks Pending|Documents Pending|Attendance Pending/i);
    expect(facultyPage).not.toMatch(/Attendance Pending|Marks Pending|Documents Pending/i);
    // Real widgets are allowed once backed by authenticated counts / published results.
    expect(studentPage).toContain("AcademicOpsPanel");
    expect(facultyPage).toContain("AcademicOpsPanel");
  });
});

describe("SEC-DASH-02 service-role key stays off the public env helper", () => {
  it("does not read the service-role key from public env", () => {
    expect(publicEnv).not.toContain("process.env.SUPABASE_SECRET_KEY");
    expect(publicEnv).not.toContain("SUPABASE_SECRET_KEY");
  });
});

describe("SEC-DASH-04 SECURITY DEFINER static review", () => {
  const helpers = [
    "current_student_profile_id",
    "current_faculty_profile_id",
    "coordinator_has_scope",
    "faculty_has_assignment",
    "faculty_can_access_student",
    "list_faculty_mapping_options",
    "faculty_is_selectable_for_mapping",
  ];

  it("pins search_path and derives identity from auth.uid() / session helpers", () => {
    const sql = `${phase5}\n${phase6}`;
    for (const name of helpers) {
      expect(sql).toContain(name);
    }
    expect(sql.match(/set search_path = public/g)?.length).toBeGreaterThanOrEqual(helpers.length);
    expect(phase5).toContain("ur.user_id = auth.uid()");
    expect(phase5).toContain("where user_id = auth.uid()");
    expect(phase6).toContain("current_app_user_institution_id()");
    expect(phase6).toContain("grant execute on function public.list_faculty_mapping_options() to authenticated");
    expect(phase6).toContain("revoke all on function public.list_faculty_mapping_options() from public, anon");
    expect(phase6).not.toContain("security definer\nset search_path = public\nas $$\n  select * from public.faculty_profiles");
  });

  it("does not create timetable or attendance tables", () => {
    expect(phase6).not.toContain("timetable_entries");
    expect(phase6).not.toContain("attendance_sessions");
    expect(phase6).not.toContain("assessments");
  });
});
