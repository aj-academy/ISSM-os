import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  activeDocumentsCount,
  fileKindLabel,
  formatAcademicActivityAction,
  formatByteSize,
  formatStudentDate,
  formatStudentDateTime,
  groupAcademicHistoryBySemester,
} from "@/lib/academic/student-record-helpers";
import type {
  StudentAssessmentRecord,
  StudentCourseSubject,
  StudentEnrolmentSummary,
  StudentSemesterAttendanceSummary,
} from "@/types/student-workspace";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("student management helpers", () => {
  it("groups subjects, attendance, and assessments cleanly by semester enrolment", () => {
    const sem1: StudentEnrolmentSummary = {
      id: "enr-1",
      programmeId: "prog-1",
      programmeName: "MBA",
      programmeCode: "MBA",
      batchId: "batch-1",
      batchName: "2026-28",
      batchCode: "2026",
      academicYearId: "ay-1",
      academicYearLabel: "AY26 — 2026-27",
      semesterId: "sem-1",
      semesterName: "Semester 1",
      semesterSequence: 1,
      sectionId: "sec-1",
      sectionName: "A",
      sectionCampusId: "camp-1",
      sectionCampusLabel: "Main (MAIN)",
      specializationId: null,
      specializationName: null,
      awardingUniversityName: null,
      status: "ACTIVE",
      effectiveFrom: "2026-07-01",
      effectiveTo: null,
      changeReason: null,
      createdAt: "2026-07-01T00:00:00Z",
    };

    const subjectsByEnrolmentId: Record<string, StudentCourseSubject[]> = {
      "enr-1": [
        {
          id: "sub-1",
          code: "MBA101",
          name: "Managerial Economics",
          programmeId: "prog-1",
          semesterId: "sem-1",
          facultyName: "Dr. Rao",
          facultyEmployeeId: "FAC-01",
        },
      ],
    };

    const attendanceBySemester: StudentSemesterAttendanceSummary[] = [
      {
        semesterId: "sem-1",
        semesterName: "Semester 1",
        sequenceNo: 1,
        conductedPeriods: 20,
        presentCount: 17,
        odCount: 1,
        absentCount: 2,
        percentage: 90,
        displayPercentage: "90%",
        meetsThreshold: true,
      },
    ];

    const assessments: StudentAssessmentRecord[] = [
      {
        assessmentId: "ass-1",
        title: "Midterm Exam",
        assessmentType: "INTERNAL",
        assessmentStatus: "COMPLETED",
        startsAt: "2026-09-10T09:00:00Z",
        maximumMarks: 50,
        marksStatus: "LOCKED",
        resultsPublishedAt: "2026-09-15T10:00:00Z",
        programmeId: "prog-1",
        batchId: "batch-1",
        semesterId: "sem-1",
        semesterName: "Semester 1",
        semesterSequence: 1,
        sectionId: "sec-1",
        sectionName: "A",
        subjectId: "sub-1",
        subjectCode: "MBA101",
        subjectName: "Managerial Economics",
        entryStatus: "PRESENT",
        marksObtained: 44,
        remarks: null,
      },
      {
        assessmentId: "ass-2",
        title: "Legacy Bridge Test",
        assessmentType: "INTERNAL",
        assessmentStatus: "COMPLETED",
        startsAt: "2026-06-15T09:00:00Z",
        maximumMarks: 25,
        marksStatus: "LOCKED",
        resultsPublishedAt: null,
        programmeId: "prog-1",
        batchId: "batch-1",
        semesterId: "sem-0",
        semesterName: "Orientation",
        semesterSequence: 0,
        sectionId: "sec-0",
        sectionName: "Bridge",
        subjectId: null,
        subjectCode: null,
        subjectName: "Bridge",
        entryStatus: "PRESENT",
        marksObtained: 21,
        remarks: null,
      },
    ];

    const grouped = groupAcademicHistoryBySemester({
      enrolments: [sem1],
      subjectsByEnrolmentId,
      attendanceBySemester,
      assessments,
    });

    expect(grouped.groups).toHaveLength(1);
    expect(grouped.groups[0].subjects).toHaveLength(1);
    expect(grouped.groups[0].attendance?.displayPercentage).toBe("90%");
    expect(grouped.groups[0].assessments.map((a) => a.assessmentId)).toEqual(["ass-1"]);
    expect(grouped.unmatchedAssessments.map((a) => a.assessmentId)).toEqual(["ass-2"]);
  });

  it("formats file metadata and activity labels cleanly", () => {
    expect(fileKindLabel("application/pdf", "marksheet.pdf")).toBe("PDF");
    expect(fileKindLabel("image/jpeg", "photo.jpg")).toBe("JPEG");
    expect(fileKindLabel("image/png", "id.png")).toBe("PNG");
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(2048)).toBe("2 KB");
    expect(formatByteSize(2 * 1024 * 1024)).toBe("2 MB");
    expect(formatAcademicActivityAction("STUDENT_PROGRESSED")).toBe("Academic placement progressed");
    expect(formatStudentDate("2026-10-23T09:22:00Z")).toBe("23/10/26");
    expect(formatStudentDateTime("2026-10-23T09:22:00Z")).toBe("23/10/26, 14:52");
    expect(
      activeDocumentsCount([
        { status: "ACTIVE" } as never,
        { status: "ARCHIVED" } as never,
        { status: "ACTIVE" } as never,
      ]),
    ).toBe(2);
  });
});

describe("student management enhancement contracts", () => {
  const peopleWorkspace = read("src/components/people/people-workspace.tsx");
  const peopleDeskTable = read("src/components/academics/desk/people-desk-data-table.tsx");
  const peopleForms = read("src/components/people/people-forms.tsx");
  const editWorkspace = read("src/components/academic/student-edit-workspace.tsx");
  const profileView = read("src/components/academic/student-profile-detail-view.tsx");
  const academicView = read("src/components/academic/student-academic-record-view.tsx");
  const modals = read("src/components/academic/people-action-modals.tsx");
  const studentsService = read("src/server/services/student-management/students.ts");
  const workspaceService = read("src/server/services/student-management/student-workspace.ts");
  const workspaceActions = read("src/server/actions/student-workspace.ts");
  const studentPage = read("src/app/(protected)/academics/admin/students/[id]/page.tsx");
  const academicPage = read("src/app/(protected)/academics/admin/students/[id]/academic/page.tsx");

  it("removes static placeholder directives from Edit Student and uses 3 real interactive tabs", () => {
    expect(peopleForms).not.toContain(
      "After creating the student, assign programme, batch, semester and section from Academic details.",
    );
    expect(peopleForms).not.toContain(
      "After save, use Upload Documents to attach files through the existing academic document system.",
    );
    expect(peopleWorkspace).toContain("StudentEditDialog");
    expect(peopleDeskTable).toContain('data-action="DOCUMENTS"');
    expect(editWorkspace).toContain("1. Basic Information");
    expect(editWorkspace).toContain("2. Academic Information");
    expect(editWorkspace).toContain("3. Documents");
    expect(editWorkspace).toContain("useUnsavedChangesGuard");
    expect(editWorkspace).toContain("AcademicDiscardChangesDialog");
  });

  it("enforces identifier immutability in Basic Information UI and server service", () => {
    expect(editWorkspace).toContain("readOnly");
    expect(studentsService).toContain("Register number is locked after creation");
    expect(studentsService).toContain("Official email is linked to the student's login account");
    expect(studentsService).toContain("assertCanManagePeople(session.roles)");
  });

  it("uses private authenticated queries and signed URLs without service-role bypass", () => {
    expect(workspaceService).toContain("createAuthenticatedServerClient");
    expect(workspaceService).not.toContain("createServiceRoleClient");
    expect(workspaceService).not.toContain("getPublicUrl");
    expect(workspaceActions).toContain("getStudentDocumentSignedUrlAction");
    expect(workspaceActions).toContain("getStudentComplianceSubmissionSignedUrlAction");
    expect(workspaceActions).toContain("requireAcademicAdmin");
  });

  it("upgrades View Student and Academic Record across both workspace modals and full detail routes", () => {
    expect(modals).toContain("StudentProfileDetailView");
    expect(modals).toContain("StudentAcademicRecordView");
    expect(studentPage).toContain("StudentProfileDetailView");
    expect(academicPage).toContain("StudentAcademicRecordView");
    expect(academicPage).toContain("EnrolmentForm");

    for (const section of [
      "Overview",
      "Academic Details",
      "Attendance",
      "Assessments & Results",
      "Documents",
      "Admissions",
      "Activity",
      "Placements",
    ]) {
      expect(profileView).toContain(section);
    }

    expect(profileView).toContain("No attendance records recorded yet.");
    expect(profileView).toContain("No academic results recorded yet.");
    expect(profileView).toContain("No academic documents uploaded yet.");
    expect(academicView).toContain(
      "Credits / SGPA / CGPA are not recorded in the academic schema",
    );
  });
});
