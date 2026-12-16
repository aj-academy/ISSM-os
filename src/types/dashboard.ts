export type FacultyMappingOption = {
  facultyProfileId: string;
  employeeId: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  status: "ACTIVE";
};

export type AcademicPlacementDto = {
  programmeName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  specializationName: string | null;
};

export type ScopeSummaryDto = {
  programmeName: string;
  batchName: string | null;
  semesterName: string | null;
  sectionName: string | null;
};

export type RecentActivityDto = {
  kind: "student" | "faculty" | "enrolment" | "assignment";
  label: string;
  at: string;
};

export type TodaysClassesMetric = {
  timezoneConfigured: boolean;
  count: number | null;
  classes?: TodaysClassSummary[];
};

export type TodaysClassSummary = {
  startTime: string;
  endTime: string;
  subjectName: string;
  sectionName: string;
  facultyName: string;
};

export type AcademicOpsMarksSummaryDto = {
  notStarted: number;
  draft: number;
  submitted: number;
  locked: number;
  published: number;
};

export type AcademicOpsSummaryDto = {
  unreadNotifications: number;
  upcomingAssessments: number;
  marks: AcademicOpsMarksSummaryDto;
  publishedResults: number | null;
};

export type SuperAdminDashboardDto = {
  activeStudents: number;
  /** When true, Students KPI must not be shown as a verified exact total. */
  activeStudentsCountIncomplete?: boolean;
  activeFaculty: number;
  /** When true, Faculty KPI must not be shown as a verified exact total. */
  activeFacultyCountIncomplete?: boolean;
  activeProgrammes: number;
  activeEnrolments: number;
  /** When true, Enrolments KPI must not be shown as a verified exact total. */
  activeEnrolmentsCountIncomplete?: boolean;
  activeAssignments: number;
  studentsWithoutEnrolment: number;
  pendingImportMappings: number;
  structure: {
    programmes: number;
    batches: number;
    semesters: number;
    sections: number;
    subjects: number;
  };
  /** When true, structure widget counts are not verified (timeout/partial failure). */
  structureCountsIncomplete?: boolean;
  recent: RecentActivityDto[];
  todaysClasses: TodaysClassesMetric;
  academicOps: AcademicOpsSummaryDto;
};

export type CoordinatorDashboardDto = {
  hasScope: boolean;
  scopes: ScopeSummaryDto[];
  studentsInScope: number;
  assignmentsInScope: number;
  facultyTeachingInScope: number;
  sectionsInScope: number;
  subjectsAssignedInScope: number;
  recentAssignments: RecentActivityDto[];
  todaysClasses: TodaysClassesMetric;
  academicOps: AcademicOpsSummaryDto;
};

export type FacultyClassDto = {
  assignmentId: string;
  subjectName: string;
  programmeName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  assignedAt: string;
};

export type FacultyInterviewAssignmentDto = {
  interviewId: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  meetingLink: string | null;
  applicationNumber: string;
  programmeName: string | null;
};

export type FacultyDashboardDto = {
  hasAssignments: boolean;
  activeClassCount: number;
  subjectCount: number;
  sectionCount: number;
  mappedStudentCount: number;
  classes: FacultyClassDto[];
  todaysClasses: TodaysClassesMetric;
  academicOps: AcademicOpsSummaryDto;
  interviews: FacultyInterviewAssignmentDto[];
  institutionTimezone: string | null;
};

export type StudentDashboardDto = {
  studentName: string;
  registerNumber: string;
  profileStatus: string;
  currentAcademicPlacement: AcademicPlacementDto | null;
  previousEnrolmentCount: number;
  todaysClasses: TodaysClassesMetric;
  academicOps: AcademicOpsSummaryDto;
};
