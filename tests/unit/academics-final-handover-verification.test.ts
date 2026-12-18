import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { academicComplianceRequirementUpsertSchema } from "@/lib/validation/academic-document-compliance";
import { FACULTY_DOCUMENTS_PATH, documentsBasePathForRole } from "@/lib/academic/documents-ui";
import { SAFE_FACULTY_DESTINATION_PRESETS } from "@/lib/notifications/direct-faculty";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("ISSM-OS Final Academics Handover Corrections", () => {
  it("Task 1: Faculty My Class Students page has no attendance UI or fetches", () => {
    const src = read("src/app/(protected)/faculty/class-students/page.tsx");
    expect(src).not.toContain("FacultyClassStudentsAttendance");
    expect(src).not.toContain("listFacultyTwiceDailySummaries");
    expect(src).not.toContain("resolveAttendanceCivilDate");
    expect(src).toContain("listOwnClassTeacherRosters");
    expect(src).toContain("FacultyScopedStudentRosterTable");
  });

  it("Task 2: Move to Placements retains ACTIVE ACADEMICS access alongside PLACEMENTS", () => {
    const placementsSrc = read("src/server/services/student-management/placements-access.ts");
    expect(placementsSrc).toContain('module: "ACADEMICS"');
    expect(placementsSrc).toContain('module: "PLACEMENTS"');

    const authSrc = read("src/server/authz/require-user.ts");
    expect(authSrc).toContain("accessModules");
    expect(authSrc).toContain("roleModules");

    const shellSrc = read("src/components/layout/dashboard-shell.tsx");
    expect(shellSrc).toContain("authorizedModules.length === 0");
  });

  it("Task 3: Faculty navigation removes duplicate Documents item and preserves Teaching Materials", () => {
    const keys = facultyNavLinks.map((l) => l.key);
    expect(keys).not.toContain("documents");
    expect(keys).toContain("teaching-materials");
    expect(FACULTY_DOCUMENTS_PATH).toBe("/academics/faculty/teaching-materials");
    expect(documentsBasePathForRole("FACULTY")).toBe("/academics/faculty/teaching-materials");
    expect(SAFE_FACULTY_DESTINATION_PRESETS.some((p) => p.path === "/academics/faculty/documents")).toBe(false);

    const pageSrc = read("src/app/(protected)/faculty/documents/page.tsx");
    expect(pageSrc).toContain('redirect(academicsPath("/academics/faculty/teaching-materials"))');
  });

  it("Task 4: 1-to-1 student personal document request schema & migration support studentProfileId", () => {
    const valid = academicComplianceRequirementUpsertSchema.safeParse({
      title: "Provisional Degree Certificate",
      description: "Upload scanned PDF",
      category: "STUDENT_CERTIFICATE",
      requirementLevel: "REQUIRED",
      studentProfileId: "11111111-1111-4111-8111-111111111111",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.studentProfileId).toBe("11111111-1111-4111-8111-111111111111");
    }

    const migration = read(
      "supabase/migrations/20261218100000_student_personal_document_requests.sql",
    );
    expect(migration).toContain("add column if not exists student_profile_id uuid");
    expect(migration).toContain("r.student_profile_id is not null and r.student_profile_id = p_student_profile_id");
    expect(migration).toContain("if v_student_profile_id is not null then");
  });

  it("Task 5: Student Bulk Import uses dedicated proxy-exempt /api/academics/admin/imports/preview route", () => {
    const routeSrc = read("src/app/api/academics/admin/imports/preview/route.ts");
    expect(routeSrc).toContain("export const maxDuration = 120");
    expect(routeSrc).toContain("createImportPreview");

    const workspaceSrc = read("src/components/people/import-workspace.tsx");
    expect(workspaceSrc).toContain("/api/academics/admin/imports/preview");
    expect(workspaceSrc).toContain('credentials: "same-origin"');
  });

  it("Task 7: Admin Attendance Corrections uses users (not profiles) and Reports Hub queries real tables", () => {
    const attendanceSrc = read("src/server/services/attendance/reports.ts");
    expect(attendanceSrc).not.toContain("requester:profiles!");
    expect(attendanceSrc).not.toContain("reviewer:profiles!");
    expect(attendanceSrc).toContain("requester:users!academic_attendance_correction_requests_requested_by_fkey");

    const hubSrc = read("src/server/services/academics/reports-hub.ts");
    expect(hubSrc).toContain('.from("academic_attendance_sessions")');
    expect(hubSrc).toContain('.from("academic_assessments")');
    expect(hubSrc).toContain('.from("timetable_entries")');
    expect(hubSrc).not.toContain('.from("attendance_sessions")');
    expect(hubSrc).not.toContain('.from("assessments")');
    expect(hubSrc).not.toContain('.from("timetable_slots")');
    expect(hubSrc).not.toContain("document_type");
  });

  it("Task 8: Academics uses unified AdmissionsNotificationBell with sound, 2s popup, and direct Academics links", () => {
    const shellSrc = read("src/components/layout/dashboard-shell.tsx");
    expect(shellSrc).toContain("<AdmissionsNotificationBell");
    expect(shellSrc).toContain('openMode="direct"');

    const providerSrc = read("src/components/notifications/admissions-notification-provider.tsx");
    expect(providerSrc).toContain("ACADEMICS_NOTIFICATIONS_UPDATED_EVENT");
    expect(providerSrc).toContain("playNotificationArrivalBeeps");
    expect(providerSrc).toContain("ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS");
  });
});
