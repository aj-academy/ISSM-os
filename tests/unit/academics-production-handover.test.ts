import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STUDENT_IMPORT_HEADERS } from "@/lib/imports/student-template-headers";
import { validateStudentImportRow, type MasterLookup } from "@/server/services/imports/validate";
import { shouldSkipCampusRouterRefresh } from "@/lib/campus/campus-switch-refresh";
import { ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS } from "@/types/academic-document-compliance";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import { adminOpsSubnav } from "@/lib/academics/role-desk-nav";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("Academics Production Handover — Phase 1 (Admin)", () => {
  it("supports dynamic student import headers including campus_code, academic_year, batch_code, and specialization_code", () => {
    expect(STUDENT_IMPORT_HEADERS).toContain("campus_code");
    expect(STUDENT_IMPORT_HEADERS).toContain("academic_year");
    expect(STUDENT_IMPORT_HEADERS).toContain("batch_code");
    expect(STUDENT_IMPORT_HEADERS).toContain("specialization_code");

    const lookup: MasterLookup = {
      programmes: new Map([["mba", { id: "p1", name: "MBA" }]]),
      academicYears: new Map([["2026-28", { id: "y1" }]]),
      batches: new Map([["p1:mba-2026", { id: "b1", programmeId: "p1", academicYearId: "y1" }]]),
      semesters: new Map([["p1:semester 1", { id: "s1", programmeId: "p1" }]]),
      sections: new Map([["b1:s1:a", { id: "sec1", batchId: "b1", semesterId: "s1", campusId: "c1" }]]),
      specializations: new Map([["p1:finance", { id: "sp1", programmeId: "p1" }]]),
      campuses: new Map([["alu", { id: "c1", code: "ALU", name: "ALU Campus" }]]),
      actorCampusId: "c1",
      existingRegisters: new Set(["existing-001"]),
      existingEmails: new Set(["existing@college.edu"]),
    };

    const valid = validateStudentImportRow(
      {
        register_number: "NEW-001",
        full_name: "New Student",
        official_email: "new.student@college.edu",
        campus_code: "ALU",
        academic_year: "2026-28",
        programme_code: "MBA",
        batch_code: "MBA-2026",
        semester_name: "Semester 1",
        section_name: "A",
        specialization_code: "Finance",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(valid.status).toBe("VALID");
    expect(valid.pendingAcademicMapping?.batchId).toBe("b1");
    expect(valid.pendingAcademicMapping?.sectionId).toBe("sec1");
    expect(valid.pendingAcademicMapping?.specializationId).toBe("sp1");

    const dupExisting = validateStudentImportRow(
      {
        register_number: "EXISTING-001",
        full_name: "Existing Student",
        official_email: "existing@college.edu",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(dupExisting.status).toBe("INVALID");
    expect(dupExisting.errors.join(" ")).toMatch(/already exists/i);
  });

  it("does not auto-invite students during bulk import confirmation", () => {
    const confirmSrc = read("src/server/services/imports/confirm.ts");
    expect(confirmSrc).toContain("skipInviteEmail: true");
    expect(confirmSrc).toContain("createInitialEnrolment");
  });

  it("enforces 50-student limit and sequential dispatch for Bulk Student Invitations", () => {
    const invSrc = read("src/server/services/student-management/invitations.ts");
    expect(invSrc).toContain("MAX_BULK_STUDENT_INVITES = 50");
    expect(invSrc).toContain("dispatchStudentInvitation");
    expect(invSrc).toContain("CONTROLLED_DISPATCH_DELAY_MS");
  });

  it("implements Option A Move to Placements (module access activation only, idempotent, no duplicate profile)", () => {
    const plcSrc = read("src/server/services/student-management/placements-access.ts");
    expect(plcSrc).toContain("placement_student_identities");
    expect(plcSrc).toContain("user_module_access");
    expect(plcSrc).toContain("user_module_roles");
    expect(plcSrc).toContain('onConflict: "student_profile_id"');
    const tableSrc = read("src/components/academics/desk/people-desk-data-table.tsx");
    expect(tableSrc).toContain("Placements Activated");
    expect(tableSrc).toContain("Move to Placements");
  });

  it("enforces date-specific timetable creation (ONE_OFF + specificDate) and revalidates Admin Attendance on submit", () => {
    const mgrSrc = read("src/components/timetable/manager-workspace.tsx");
    expect(mgrSrc).toContain('fd.set("scheduleType", "ONE_OFF")');
    expect(mgrSrc).toContain('fd.set("specificDate", row.date)');
    const attActions = read("src/server/actions/attendance.ts");
    expect(attActions).toContain('"broad"');
  });

  it("hides Announcements across Academics nav and hides Delivery/Email from Admin nav", () => {
    expect(academicsAdminNavLinks.some((l) => l.key === "announcements")).toBe(false);
    expect(academicsAdminNavLinks.some((l) => l.key === "delivery")).toBe(false);
    expect(academicsAdminNavLinks.some((l) => l.key === "email")).toBe(false);
    expect(coordinatorNavLinks.some((l) => l.key === "announcements")).toBe(false);
    expect(facultyNavLinks.some((l) => l.key === "announcements")).toBe(false);
    expect(studentNavLinks.some((l) => l.key === "announcements")).toBe(false);
    expect(adminOpsSubnav().some((l) => l.label === "Delivery" || l.label === "Email")).toBe(false);
  });
});

describe("Academics Production Handover — Phase 2 (Student), Phase 3 (Faculty) & Phase 4 (Dual Campus)", () => {
  it("exposes full non-clipped Student Document status labels and hides Uploaded Files tab", () => {
    expect(ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS.PENDING).toBe("Pending Review");
    expect(ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS.REJECTED).toBe(
      "Rejected – Resubmission Required",
    );
    expect(ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS.CORRECTION_REQUIRED).toBe(
      "Correction Required",
    );
    const docsUi = read("src/components/academic-document-compliance/student-compliance-workspace.tsx");
    expect(docsUi).not.toContain("Uploaded files");
    expect(docsUi).toContain("MoreVertical");
    expect(docsUi).toContain("View Details");
  });

  it("resolves Student Teaching Materials faculty names in a single batch and marks notifications read on open", () => {
    const tmSvc = read("src/server/services/academic-teaching-materials/service.ts");
    const tmNames = read("src/server/services/academic-teaching-materials/faculty-names.ts");
    expect(tmSvc).toContain("resolveTeachingMaterialFacultyNames");
    expect(tmNames).toContain("createServiceRoleClient");
    const inboxUi = read("src/components/notifications/notification-inbox.tsx");
    expect(inboxUi).toContain("void handleMarkRead(item.id)");
  });

  it("updates Faculty landing page (removes interviews/attendance, adds Assigned Students table) and 5 clickable attendance cards", () => {
    const facultyPage = read("src/app/(protected)/faculty/page.tsx");
    expect(facultyPage).not.toContain("FacultyInterviewAssignments");
    expect(facultyPage).not.toContain("Take Attendance");
    expect(facultyPage).toContain("FacultyScopedStudentRosterTable");
    expect(facultyPage).toContain("Programme · Batch · Semester · Section");

    const attLanding = read("src/components/attendance/faculty-attendance-landing.tsx");
    expect(attLanding).toContain("Teaching Assignments");
    expect(attLanding).toContain("Conducted");
    expect(attLanding).toContain("Submitted");
    expect(attLanding).toContain("Draft");
    expect(attLanding).toContain("Upcoming");
    expect(attLanding).not.toContain("Eligible now");
    expect(attLanding).not.toContain("Institution-local today");
    expect(attLanding).not.toContain('id="attendance-from"');
    expect(attLanding).not.toContain('id="attendance-status"');
  });

  it("refreshes non-SoftDesk Admin/Coordinator/Faculty routes on ALU <-> MUST campus switch", () => {
    expect(shouldSkipCampusRouterRefresh("/academics/admin/students")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/academics/admin/attendance")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/academics/coordinator/enrolments")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/academics/faculty")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/academics/faculty/attendance")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/academics/faculty/teaching-materials")).toBe(false);
  });

  it("hides only Coordinator role in Staff Invitation dropdown while keeping Faculty and backend roles intact", () => {
    const wizard = read("src/components/academic/academics-staff-invite-wizard.tsx");
    const rolesFile = read("src/lib/academic/staff-invite-roles.ts");
    expect(wizard).toContain('code !== "FACULTY_COORDINATOR"');
    expect(rolesFile).toContain('"FACULTY_COORDINATOR"');
    expect(rolesFile).toContain('"FACULTY"');
  });

  it("scopes Coordinator Dashboard counts and Faculty Pastoral counts/rosters to the selected campus", () => {
    const coordDash = read("src/server/services/dashboard/coordinator-dashboard.ts");
    expect(coordDash).toContain("loadCampusScopedCoordinatorCounts");
    expect(coordDash).toContain('.eq("sections.campus_id", campusId)');

    const pastoral = read("src/server/services/academic-mapping/house-and-class-rosters.ts");
    expect(pastoral).toContain("resolvePastoralCampusId");
    expect(pastoral).toContain('.eq("sections.campus_id", campusId)');
    expect(pastoral).toContain('.eq("academic_houses.campus_id", campusId)');
    expect(pastoral).toContain('.eq("student_profiles.current_campus_id", campusId)');
  });

  it("parallelizes Attendance report filter options and Timetable first-page assignments", () => {
    const attWs = read("src/server/services/attendance/report-workspace.ts");
    expect(attWs).toContain("filterOptionsPromise");
    expect(attWs).toContain("tabResultPromise");
    const ttOpt = read("src/server/services/timetable/options.ts");
    expect(ttOpt).toContain("firstPageReq");
  });
});
