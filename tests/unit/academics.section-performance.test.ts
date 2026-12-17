import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

function collectPageRoutes(dir: string, baseUrl: string): string[] {
  const abs = path.resolve(process.cwd(), dir);
  const out: string[] = [];
  for (const entry of readdirSync(abs)) {
    const full = path.join(abs, entry);
    if (statSync(full).isDirectory()) {
      const segment = entry.startsWith("[") ? `:${entry.slice(1, -1)}` : entry;
      out.push(...collectPageRoutes(path.join(dir, entry), `${baseUrl}/${segment}`));
      continue;
    }
    if (entry === "page.tsx") out.push(baseUrl || "/");
  }
  return out;
}

/** Canonical Academics page inventory used for the section×role coverage gate. */
const ACADEMICS_ROUTES = [
  "/academics",
  "/academics/dashboard",
  "/academics/admin",
  "/academics/admin/academic",
  "/academics/admin/students",
  "/academics/admin/students/handover",
  "/academics/admin/students/transfers",
  "/academics/admin/students/import",
  "/academics/admin/students/:id",
  "/academics/admin/students/:id/academic",
  "/academics/admin/faculty",
  "/academics/admin/faculty/import",
  "/academics/admin/faculty/:id",
  "/academics/admin/houses",
  "/academics/admin/mappings",
  "/academics/admin/mentors",
  "/academics/admin/pending-mappings",
  "/academics/admin/placement-data",
  "/academics/admin/reports",
  "/academics/admin/scheduling",
  "/academics/admin/scopes",
  "/academics/admin/timetable",
  "/academics/admin/attendance",
  "/academics/admin/assessments",
  "/academics/admin/assessments/new",
  "/academics/admin/assessments/:id",
  "/academics/admin/assessments/reports",
  "/academics/admin/marks",
  "/academics/admin/marks/:assessmentId",
  "/academics/admin/marks/reports",
  "/academics/admin/documents",
  "/academics/admin/announcements",
  "/academics/admin/notifications",
  "/academics/admin/delivery",
  "/academics/admin/email",
  "/academics/coordinator",
  "/academics/coordinator/enrolments",
  "/academics/coordinator/faculty",
  "/academics/coordinator/students/:id",
  "/academics/coordinator/mappings",
  "/academics/coordinator/reports",
  "/academics/coordinator/scheduling",
  "/academics/coordinator/timetable",
  "/academics/coordinator/attendance",
  "/academics/coordinator/assessments",
  "/academics/coordinator/assessments/new",
  "/academics/coordinator/assessments/:id",
  "/academics/coordinator/assessments/reports",
  "/academics/coordinator/marks",
  "/academics/coordinator/marks/:assessmentId",
  "/academics/coordinator/marks/reports",
  "/academics/coordinator/documents",
  "/academics/coordinator/announcements",
  "/academics/coordinator/notifications",
  "/academics/faculty",
  "/academics/faculty/class-students",
  "/academics/faculty/classes",
  "/academics/faculty/classes/:assignmentId",
  "/academics/faculty/interviews",
  "/academics/faculty/interviews/:interviewId",
  "/academics/faculty/timetable",
  "/academics/faculty/attendance",
  "/academics/faculty/attendance/session/:sessionId",
  "/academics/faculty/assessments",
  "/academics/faculty/assessments/new",
  "/academics/faculty/assessments/:id",
  "/academics/faculty/assessments/reports",
  "/academics/faculty/marks",
  "/academics/faculty/marks/:assessmentId",
  "/academics/faculty/marks/reports",
  "/academics/faculty/mentees",
  "/academics/faculty/documents",
  "/academics/faculty/teaching-materials",
  "/academics/faculty/announcements",
  "/academics/faculty/notifications",
  "/academics/faculty/profile",
  "/academics/student",
  "/academics/student/timetable",
  "/academics/student/attendance",
  "/academics/student/assessments",
  "/academics/student/assessments/:id",
  "/academics/student/results",
  "/academics/student/results/:assessmentId",
  "/academics/student/documents",
  "/academics/student/teaching-materials",
  "/academics/student/announcements",
  "/academics/student/notifications",
  "/academics/student/profile",
] as const;

describe("Academics section performance — coverage gate", () => {
  it("discovers every active Academics page route (placement mirrors excluded)", () => {
    const admin = collectPageRoutes("src/app/(protected)/academics", "/academics").filter(
      (route) => !route.includes("/placement/"),
    );
    const coordinator = collectPageRoutes("src/app/(protected)/coordinator", "/academics/coordinator");
    const faculty = collectPageRoutes("src/app/(protected)/faculty", "/academics/faculty");
    const student = collectPageRoutes("src/app/(protected)/student", "/academics/student");
    const discovered = [...new Set([...admin, ...coordinator, ...faculty, ...student])].sort();
    const expected = [...ACADEMICS_ROUTES].sort();
    expect(discovered).toEqual(expected);
    // Count stays tied to the inventory so intentional route additions update one source of truth.
    expect(discovered).toHaveLength(expected.length);
    expect(discovered.filter((route) => route === "/academics/coordinator/faculty")).toHaveLength(1);
    expect(new Set(discovered).size).toBe(discovered.length);
  });

  it("keeps academics role rewrites for coordinator/faculty/student trees", () => {
    const config = read("next.config.ts");
    expect(config).toMatch(/source:\s*["']\/academics\/coordinator\/:path\*["']/);
    expect(config).toMatch(/source:\s*["']\/academics\/faculty\/:path\*["']/);
    expect(config).toMatch(/source:\s*["']\/academics\/student\/:path\*["']/);
  });
});

describe("Academics section performance — query shape regressions", () => {
  it("batches attendance draft saves instead of per-mark N+1 upserts", () => {
    const src = read("src/server/services/attendance/faculty-workspace.ts");
    const start = src.indexOf("export async function saveAttendanceDraftMarks");
    const end = src.indexOf("export async function ", start + 1);
    const fn = src.slice(start, end);
    expect(fn).toContain('.upsert(');
    expect(fn).toContain('onConflict: "attendance_session_id,student_profile_id"');
    expect(fn).toContain("assertStudentsEligibleForSession(");
    expect(fn).not.toContain("markAttendanceEntry(");
    const entries = read("src/server/services/attendance/entries.ts");
    expect(entries).toContain("loadSessionRoster(input.sessionId)");
    expect(entries).not.toContain('.in("id", enrolmentIds)');
  });

  it("parallelizes faculty period-class loaders and narrows session selects", () => {
    const src = read("src/server/services/attendance/faculty-workspace.ts");
    const start = src.indexOf("export async function listFacultyPeriodClassesForDate");
    const end = src.indexOf("export async function ", start + 1);
    const fn = src.slice(start, end);
    expect(fn).toContain("Promise.all([");
    expect(fn).toContain("listOwnFacultyAssignmentsLabeled()");
    expect(fn).toContain("resolveOwnFacultyWeek(attendanceDate)");
    expect(fn).toContain('.select("id, status, conduct_status, timetable_entry_id")');
  });

  it("scopes faculty/student timetable weeks instead of institution-wide published pulls", () => {
    const src = read("src/server/services/timetable/resolve.ts");
    expect(src).toContain("facultyAssignmentIds");
    expect(src).toContain("sectionId");
    expect(src).toContain("getFacultyAssignmentsFromSession");
    expect(src).toContain("getActiveStudentEnrolment");
    expect(src).toContain('.in("faculty_assignment_id",');
  });

  it("memoizes timezone, threshold, and own faculty assignments per request", () => {
    expect(read("src/server/services/timetable/timezone.ts")).toContain(
      "export const getInstitutionTimezone = cache(",
    );
    expect(read("src/server/services/attendance/settings.ts")).toContain(
      "const loadAttendanceThresholdPercent = cache(",
    );
    expect(read("src/server/services/academic-mapping/assignments.ts")).toContain(
      "export const listOwnFacultyAssignmentsLabeled = cache(",
    );
    expect(read("src/server/authz/academic-access.ts")).toContain(
      "export const getFacultyAssignmentsFromSession = cache(",
    );
  });

  it("avoids select(*) on admin people lists and overfetch on published result detail", () => {
    const students = read("src/server/services/student-management/students.ts");
    const faculty = read("src/server/services/faculty-management/faculty.ts");
    const marks = read("src/server/services/academic-marks/service.ts");
    const listStudents = students.slice(
      students.indexOf("export async function listStudents"),
      students.indexOf("export async function ", students.indexOf("export async function listStudents") + 1),
    );
    const listFaculty = faculty.slice(
      faculty.indexOf("export async function listFaculty"),
      faculty.indexOf("export async function ", faculty.indexOf("export async function listFaculty") + 1),
    );
    expect(listStudents).toContain("register_number, full_name, official_email");
    expect(listStudents).not.toMatch(/\.select\(\s*["']\*["']/);
    expect(listFaculty).toContain("employee_id, full_name, official_email");
    expect(listFaculty).not.toMatch(/\.select\(\s*["']\*["']/);

    const detail = marks.slice(
      marks.indexOf("export async function getStudentPublishedResult"),
      marks.indexOf("export async function ", marks.indexOf("export async function getStudentPublishedResult") + 1),
    );
    expect(detail).toContain('.eq("assessment_id", assessmentId)');
    expect(detail).not.toContain("listStudentPublishedResults()");
  });

  it("parallelizes marks/assessments loaders and lightweight attendance overview shortage counts", () => {
    const marksWorkspace = read("src/server/services/academic-marks/workspace.ts");
    const assessmentWorkspace = read("src/server/services/academic-assessments/workspace.ts");
    const reports = read("src/server/services/attendance/reports.ts");
    expect(marksWorkspace).toContain("loadMarksRoster(data.assessment)");
    expect(marksWorkspace).toContain("listMarksCorrections(assessmentId)");
    expect(assessmentWorkspace).toMatch(
      /Promise\.all\(\[\s*listAssessmentScopeOptions\(role\),\s*loadTimeZone\(session\),/,
    );
    expect(reports).toContain("loadShortageOverviewCounts");
    expect(reports).not.toMatch(
      /getAttendanceOverviewMetrics[\s\S]*listAttendanceShortageReport\(/,
    );
  });

  it("bounds student attendance history queries used for percentage cards", () => {
    const src = read("src/server/services/attendance/calculation.ts");
    expect(src).toContain('.eq("academic_attendance_sessions.mode", "PERIOD_WISE")');
    expect(src).toContain('.eq("academic_attendance_sessions.conduct_status", "CONDUCTED")');
    expect(src).toContain(".limit(5000)");
  });
});
