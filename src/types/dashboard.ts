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

export type SuperAdminDashboardDto = {
  activeStudents: number;
  activeFaculty: number;
  activeProgrammes: number;
  activeEnrolments: number;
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
  recent: RecentActivityDto[];
  todaysClasses: TodaysClassesMetric;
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

export type FacultyDashboardDto = {
  hasAssignments: boolean;
  activeClassCount: number;
  subjectCount: number;
  sectionCount: number;
  mappedStudentCount: number;
  classes: FacultyClassDto[];
  todaysClasses: TodaysClassesMetric;
};

export type StudentDashboardDto = {
  studentName: string;
  registerNumber: string;
  profileStatus: string;
  currentAcademicPlacement: AcademicPlacementDto | null;
  previousEnrolmentCount: number;
  todaysClasses: TodaysClassesMetric;
};
