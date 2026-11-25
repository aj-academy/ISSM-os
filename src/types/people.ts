export const STUDENT_STATUSES = [
  "ACTIVE",
  "INACTIVE",
  "COMPLETED",
  "DISCONTINUED",
] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  COMPLETED: "Completed / Alumni (label pending client confirmation)",
  DISCONTINUED: "Discontinued (label pending client confirmation)",
};

export const FACULTY_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type FacultyStatus = (typeof FACULTY_STATUSES)[number];

export type StudentProfile = {
  id: string;
  institution_id: string;
  user_id: string;
  register_number: string;
  full_name: string;
  official_email: string;
  mobile: string | null;
  status: StudentStatus;
  created_at: string;
  updated_at: string;
};

export type FacultyProfile = {
  id: string;
  institution_id: string;
  user_id: string;
  employee_id: string;
  full_name: string;
  official_email: string;
  phone: string | null;
  alternate_phone?: string | null;
  personal_email?: string | null;
  address?: string | null;
  qualifications?: string | null;
  specialization?: string | null;
  department: string | null;
  designation: string | null;
  status: FacultyStatus;
  created_at: string;
  updated_at: string;
};

export type PendingAcademicMapping = {
  programmeCode?: string;
  batchName?: string;
  academicYearCode?: string;
  semesterName?: string;
  sectionName?: string;
  specializationName?: string;
  programmeId?: string;
  batchId?: string;
  academicYearId?: string;
  semesterId?: string;
  sectionId?: string;
  specializationId?: string;
};

export const IMPORT_JOB_TYPES = ["STUDENT", "FACULTY"] as const;
export type ImportJobType = (typeof IMPORT_JOB_TYPES)[number];

export type ImportJob = {
  id: string;
  institution_id?: string;
  type: ImportJobType;
  status: string;
  source_filename: string;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  imported_rows: number;
  failed_rows: number;
  skipped_rows: number;
  created_at: string;
};

export type ImportJobRow = {
  id: string;
  row_number: number;
  status: string;
  errors: string[];
  normalized_payload: {
    identity?: Record<string, string | null>;
    pendingAcademicMapping?: PendingAcademicMapping | null;
  };
};
