export const ENROLMENT_STATUSES = ["ACTIVE", "CLOSED"] as const;
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number];

export const ASSIGNMENT_STATUSES = ["ACTIVE", "ENDED"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const ACADEMIC_MAPPING_STATUSES = ["NONE", "PENDING", "APPLIED", "SKIPPED"] as const;
export type AcademicMappingStatus = (typeof ACADEMIC_MAPPING_STATUSES)[number];

export type AcademicDimensions = {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  specializationId?: string | null;
};

export type CoordinatorScope = {
  id?: string;
  programmeId: string | null;
  batchId: string | null;
  semesterId: string | null;
  sectionId: string | null;
};

export type StudentAcademicEnrolment = {
  id: string;
  institution_id: string;
  student_profile_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  specialization_id: string | null;
  awarding_university_id?: string | null;
  status: EnrolmentStatus;
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type FacultyAssignment = {
  id: string;
  institution_id: string;
  faculty_profile_id: string;
  subject_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  specialization_id?: string | null;
  status: AssignmentStatus;
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type EnrolmentLabelView = StudentAcademicEnrolment & {
  programme_name?: string | null;
  batch_name?: string | null;
  semester_name?: string | null;
  section_name?: string | null;
  specialization_name?: string | null;
  awarding_university_name?: string | null;
};

export type MappingListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: "ACTIVE" | "ENDED" | "ALL";
  assignmentType?: "SUBJECT" | "CLASS_TEACHER" | "ALL";
  academicYearId?: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
  subjectId?: string;
  facultyProfileId?: string;
};

export type AssignmentLabelView = FacultyAssignment & {
  faculty_name?: string | null;
  employee_id?: string | null;
  subject_name?: string | null;
  programme_name?: string | null;
  batch_name?: string | null;
  semester_name?: string | null;
  section_name?: string | null;
};
