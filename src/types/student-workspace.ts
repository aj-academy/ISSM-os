import type { AcademicDocumentMetadata } from "@/types/academic-documents";
import type { AcademicComplianceSubmissionStatus, AcademicDocumentAllowedMime } from "@/types/academic-document-compliance";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";
import type { AttendancePercentageSummary } from "@/types/attendance";
import type { CampusTransferHistoryRow } from "@/server/services/campuses/transfer";
import type { StudentProfile } from "@/types/people";

export type StudentAcademicOption = {
  id: string;
  label: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string | null;
  sequenceNo?: number;
  academicYearId?: string | null;
  academicYearLabel?: string | null;
};

export type StudentAcademicSelectOptions = {
  programmes: StudentAcademicOption[];
  academicYears: StudentAcademicOption[];
  batches: Array<
    StudentAcademicOption & {
      programmeId: string;
      academicYearId: string | null;
      academicYearLabel: string | null;
    }
  >;
  semesters: Array<StudentAcademicOption & { programmeId: string; sequenceNo: number }>;
  sections: Array<
    StudentAcademicOption & { batchId: string; semesterId: string; academicYearId: string | null }
  >;
  specializations: Array<StudentAcademicOption & { programmeId: string }>;
};

export type StudentEnrolmentSummary = {
  id: string;
  programmeId: string;
  programmeName: string;
  programmeCode: string;
  batchId: string;
  batchName: string;
  batchCode: string | null;
  academicYearId: string | null;
  academicYearLabel: string | null;
  semesterId: string;
  semesterName: string;
  semesterSequence: number | null;
  sectionId: string;
  sectionName: string;
  sectionCampusId: string | null;
  sectionCampusLabel: string | null;
  specializationId: string | null;
  specializationName: string | null;
  awardingUniversityName: string | null;
  status: "ACTIVE" | "CLOSED";
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  createdAt: string;
};

export type StudentCourseSubject = {
  id: string;
  code: string;
  name: string;
  programmeId: string;
  semesterId: string | null;
  facultyName: string | null;
  facultyEmployeeId: string | null;
};

export type StudentSubjectAttendanceSummary = {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  conductedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number | null;
  displayPercentage: string | null;
  meetsThreshold: boolean | null;
};

export type StudentSemesterAttendanceSummary = {
  semesterId: string;
  semesterName: string;
  sequenceNo: number | null;
  conductedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number | null;
  displayPercentage: string | null;
  meetsThreshold: boolean | null;
};

export type StudentAssessmentRecord = {
  assessmentId: string;
  title: string;
  assessmentType: string;
  assessmentStatus: string;
  startsAt: string;
  maximumMarks: number;
  marksStatus: string | null;
  resultsPublishedAt: string | null;
  programmeId: string;
  batchId: string;
  semesterId: string;
  semesterName: string;
  semesterSequence: number | null;
  sectionId: string;
  sectionName: string;
  subjectId: string | null;
  subjectCode: string | null;
  subjectName: string;
  entryStatus: AcademicMarkEntryStatus | null;
  marksObtained: number | null;
  remarks: string | null;
};

export type StudentComplianceSubmissionSummary = {
  id: string;
  requirementId: string;
  requirementTitle: string;
  category: string;
  requirementLevel: string;
  dueAt: string | null;
  version: number;
  status: AcademicComplianceSubmissionStatus;
  originalFileName: string;
  mimeType: AcademicDocumentAllowedMime;
  fileSizeBytes: number;
  uploadedAt: string;
  reviewedAt: string | null;
  reviewReason: string | null;
};

export type StudentAdmissionsConnection = {
  confirmationId: string;
  handoverId: string | null;
  admissionNumber: string;
  applicationNumber: string;
  admissionDate: string | null;
  admissionStatus: string;
  handoverStatus: string | null;
  workspaceStatus: string;
  awardingUniversityName: string | null;
  programmeName: string;
};

export type StudentActivityItem = {
  id: string;
  createdAt: string;
  action: string;
  actionLabel: string;
  entityType: string;
  actorRole: string | null;
  reason: string | null;
  summary: string;
};

export type StudentPlacementSummary = {
  houseName: string | null;
  houseCode: string | null;
  mentorName: string | null;
  hasPlacementIdentity: boolean;
  registrationsCount: number;
  offersCount: number;
  latestOfferStatus: string | null;
  latestOfferRole: string | null;
  authorized: boolean;
};

export type StudentProfileLazySection =
  | "attendance"
  | "assessments"
  | "documents"
  | "admissions"
  | "activity"
  | "placements";

export type StudentCompleteRecord = {
  student: StudentProfile & { current_campus_id?: string | null };
  institutionName: string;
  institutionShortName: string | null;
  currentCampusId: string | null;
  currentCampusLabel: string;
  accountStatus: string | null;
  lastSignInAt: string | null;
  enrolments: StudentEnrolmentSummary[];
  currentEnrolment: StudentEnrolmentSummary | null;
  subjectsByEnrolmentId: Record<string, StudentCourseSubject[]>;
  attendance: {
    overall: AttendancePercentageSummary;
    bySubject: StudentSubjectAttendanceSummary[];
    bySemester: StudentSemesterAttendanceSummary[];
  };
  assessments: StudentAssessmentRecord[];
  documents: AcademicDocumentMetadata[];
  complianceSubmissions: StudentComplianceSubmissionSummary[];
  admissionsConnection: StudentAdmissionsConnection | null;
  transferHistory: CampusTransferHistoryRow[];
  activity: StudentActivityItem[];
  placements: StudentPlacementSummary;
  mayTransfer: boolean;
};

export type StudentFacultyMentoringHouseOption = {
  id: string;
  label: string;
  mentorName: string | null;
  mentorUserId: string | null;
  studentCount: number;
  status: "ACTIVE" | "INACTIVE";
};

export type StudentFacultyMentoringFacultyOption = {
  userId: string;
  fullName: string;
  employeeId: string | null;
};

export type StudentFacultyMentoringPreview = {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  sectionName: string | null;
  sectionStudentCount: number;
  subjectFaculty: StudentCourseSubject[];
  classTeacherUserId: string | null;
  classTeacherName: string | null;
  classTeacherEffectiveFrom: string | null;
  /** True when an ACTIVE section Class Teacher exists but is invisible to this session (e.g. null scope). */
  classTeacherInaccessible: boolean;
  facultyOptions: StudentFacultyMentoringFacultyOption[];
  houses: StudentFacultyMentoringHouseOption[];
  currentHouseId: string | null;
  currentHouseName: string | null;
  currentMentorUserId: string | null;
  currentMentorName: string | null;
  setupLinks: {
    facultyAssignments: string;
    sections: string;
    houses: string;
    mentors: string;
  };
};

export type StudentEditContext = {
  student: StudentProfile & { current_campus_id?: string | null };
  institutionName: string;
  currentCampusId: string | null;
  currentCampusLabel: string;
  accountStatus: string | null;
  enrolments: StudentEnrolmentSummary[];
  currentEnrolment: StudentEnrolmentSummary | null;
  currentSubjects: StudentCourseSubject[];
  academicOptions: StudentAcademicSelectOptions | null;
  campusScopeMessage: string | null;
  documents: AcademicDocumentMetadata[];
  complianceSubmissions: StudentComplianceSubmissionSummary[];
  canUploadDocuments: boolean;
  canArchiveDocuments: boolean;
  /** Campus houses for individual student house allocation (existing RPC). */
  houseOptions: StudentFacultyMentoringHouseOption[];
  currentHouseId: string | null;
  currentHouseName: string | null;
  currentMentorUserId: string | null;
  currentMentorName: string | null;
};
