import type { AcademicDocumentMetadata } from "@/types/academic-documents";
import type {
  StudentAssessmentRecord,
  StudentCourseSubject,
  StudentEnrolmentSummary,
  StudentSemesterAttendanceSummary,
} from "@/types/student-workspace";

export type StudentSemesterHistoryGroup = {
  enrolment: StudentEnrolmentSummary;
  subjects: StudentCourseSubject[];
  attendance: StudentSemesterAttendanceSummary | null;
  assessments: StudentAssessmentRecord[];
};

export function formatStudentDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function formatStudentDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export function fileKindLabel(mimeType: string, fileName: string): string {
  const lower = fileName.toLowerCase();
  if (mimeType === "application/pdf" || lower.endsWith(".pdf")) return "PDF";
  if (mimeType === "image/jpeg" || /\.jpe?g$/i.test(lower)) return "JPEG";
  if (mimeType === "image/png" || lower.endsWith(".png")) return "PNG";
  return mimeType || "File";
}

export function formatAcademicActivityAction(action: string): string {
  switch (action) {
    case "STUDENT_CREATED":
      return "Student profile created";
    case "STUDENT_UPDATED":
      return "Student profile updated";
    case "STUDENT_STATUS_CHANGED":
      return "Student status changed";
    case "ENROLMENT_CREATED":
      return "Academic enrolment assigned";
    case "STUDENT_PROGRESSED":
      return "Academic placement progressed";
    case "ACADEMIC_DOCUMENT_UPLOAD":
      return "Document uploaded";
    case "ACADEMIC_DOCUMENT_ARCHIVE":
      return "Document archived";
    case "STUDENT_CAMPUS_TRANSFER_INITIATED":
      return "Campus transfer initiated";
    case "STUDENT_CAMPUS_TRANSFER_COMPLETED":
      return "Campus transfer completed";
    default:
      return action
        .toLowerCase()
        .split("_")
        .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
        .join(" ");
  }
}

export function groupAcademicHistoryBySemester(input: {
  enrolments: StudentEnrolmentSummary[];
  subjectsByEnrolmentId: Record<string, StudentCourseSubject[]>;
  attendanceBySemester: StudentSemesterAttendanceSummary[];
  assessments: StudentAssessmentRecord[];
}): {
  groups: StudentSemesterHistoryGroup[];
  unmatchedAssessments: StudentAssessmentRecord[];
} {
  const attendanceMap = new Map(
    input.attendanceBySemester.map((row) => [row.semesterId, row]),
  );
  const matchedAssessmentKeys = new Set<string>();

  const groups = input.enrolments.map((enrolment) => {
    const subjects = input.subjectsByEnrolmentId[enrolment.id] ?? [];
    const semesterAssessments = input.assessments.filter((assessment) => {
      const matches =
        assessment.programmeId === enrolment.programmeId &&
        assessment.batchId === enrolment.batchId &&
        assessment.semesterId === enrolment.semesterId &&
        assessment.sectionId === enrolment.sectionId;
      if (matches) {
        matchedAssessmentKeys.add(`${assessment.assessmentId}:${enrolment.semesterId}`);
      }
      return matches;
    });

    return {
      enrolment,
      subjects,
      attendance: attendanceMap.get(enrolment.semesterId) ?? null,
      assessments: semesterAssessments,
    };
  });

  const unmatchedAssessments = input.assessments.filter(
    (assessment) => !matchedAssessmentKeys.has(`${assessment.assessmentId}:${assessment.semesterId}`),
  );

  return { groups, unmatchedAssessments };
}

export function activeDocumentsCount(documents: AcademicDocumentMetadata[]): number {
  return documents.filter((doc) => doc.status === "ACTIVE").length;
}
