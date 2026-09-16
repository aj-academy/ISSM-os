export const PLACEMENT_COMPANY_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type PlacementCompanyStatus = (typeof PLACEMENT_COMPANY_STATUSES)[number];

export const PLACEMENT_COMPANY_STATUS_LABELS: Record<PlacementCompanyStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export const PLACEMENT_COMPANY_AUDIT_ACTIONS = [
  "PLACEMENT_COMPANY_CREATED",
  "PLACEMENT_COMPANY_UPDATED",
  "PLACEMENT_COMPANY_STATUS_CHANGED",
] as const;
export type PlacementCompanyAuditAction = (typeof PLACEMENT_COMPANY_AUDIT_ACTIONS)[number];

export type PlacementCompany = {
  id: string;
  institution_id: string;
  company_code: string;
  company_name: string;
  industry: string | null;
  website: string | null;
  status: PlacementCompanyStatus;
  contact_person_name: string | null;
  contact_person_email: string | null;
  contact_person_mobile: string | null;
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementCompanyListItem = Pick<
  PlacementCompany,
  | "id"
  | "institution_id"
  | "company_code"
  | "company_name"
  | "industry"
  | "website"
  | "status"
  | "created_at"
  | "updated_at"
>;

export function companyAuditSnapshot(row: {
  company_code: string;
  company_name: string;
  status: string;
  industry?: string | null;
}) {
  return {
    company_code: row.company_code,
    company_name: row.company_name,
    status: row.status,
    industry: row.industry ?? null,
  };
}

export const PLACEMENT_DRIVE_STATUSES = [
  "DRAFT",
  "OPEN",
  "REGISTRATION_CLOSED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type PlacementDriveStatus = (typeof PLACEMENT_DRIVE_STATUSES)[number];

export const PLACEMENT_DRIVE_STATUS_LABELS: Record<PlacementDriveStatus, string> = {
  DRAFT: "Draft",
  OPEN: "Open",
  REGISTRATION_CLOSED: "Registration closed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const PLACEMENT_EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "INTERNSHIP",
  "INTERNSHIP_TO_FULL_TIME",
  "APPRENTICESHIP",
  "CONTRACT",
] as const;
export type PlacementEmploymentType = (typeof PLACEMENT_EMPLOYMENT_TYPES)[number];

export const PLACEMENT_EMPLOYMENT_TYPE_LABELS: Record<PlacementEmploymentType, string> = {
  FULL_TIME: "Full time",
  INTERNSHIP: "Internship",
  INTERNSHIP_TO_FULL_TIME: "Internship to full time",
  APPRENTICESHIP: "Apprenticeship",
  CONTRACT: "Contract",
};

export const PLACEMENT_WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
export type PlacementWorkMode = (typeof PLACEMENT_WORK_MODES)[number];

export const PLACEMENT_WORK_MODE_LABELS: Record<PlacementWorkMode, string> = {
  ONSITE: "On-site",
  HYBRID: "Hybrid",
  REMOTE: "Remote",
};

export const PLACEMENT_DRIVE_AUDIT_ACTIONS = [
  "PLACEMENT_DRIVE_CREATED",
  "PLACEMENT_DRIVE_UPDATED",
  "PLACEMENT_DRIVE_OPENED",
  "PLACEMENT_DRIVE_REGISTRATION_CLOSED",
  "PLACEMENT_DRIVE_STARTED",
  "PLACEMENT_DRIVE_COMPLETED",
  "PLACEMENT_DRIVE_CANCELLED",
] as const;
export type PlacementDriveAuditAction = (typeof PLACEMENT_DRIVE_AUDIT_ACTIONS)[number];

export type PlacementDrive = {
  id: string;
  institution_id: string;
  company_id: string;
  drive_code: string;
  title: string;
  job_role: string;
  job_description: string | null;
  employment_type: PlacementEmploymentType;
  ctc_min: number | string | null;
  ctc_max: number | string | null;
  ctc_currency: string;
  job_location: string;
  work_mode: PlacementWorkMode;
  registration_opens_at: string | null;
  registration_deadline: string | null;
  drive_start_at: string | null;
  drive_end_at: string | null;
  status: PlacementDriveStatus;
  internal_notes: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  placement_companies?: {
    company_code: string;
    company_name: string;
  } | Array<{
    company_code: string;
    company_name: string;
  }> | null;
};

export function driveAuditSnapshot(row: {
  drive_code: string;
  title: string;
  company_id: string;
  status: string;
  job_role?: string;
  registration_deadline?: string | null;
  drive_start_at?: string | null;
}) {
  return {
    drive_code: row.drive_code,
    title: row.title,
    company_id: row.company_id,
    status: row.status,
    job_role: row.job_role ?? null,
    registration_deadline: row.registration_deadline ?? null,
    drive_start_at: row.drive_start_at ?? null,
  };
}

export const PLACEMENT_ELIGIBILITY_AUDIT_ACTIONS = [
  "PLACEMENT_ELIGIBILITY_RULE_CREATED",
  "PLACEMENT_ELIGIBILITY_SNAPSHOT_GENERATED",
] as const;
export type PlacementEligibilityAuditAction = (typeof PLACEMENT_ELIGIBILITY_AUDIT_ACTIONS)[number];

export type PlacementEligibilityRule = {
  id: string;
  institution_id: string;
  drive_id: string;
  rule_version: number;
  programme_ids: string[];
  batch_ids: string[];
  semester_ids: string[];
  section_ids: string[];
  specialization_ids: string[];
  created_at: string;
  created_by: string | null;
};

export type PlacementEligibilityGeneration = {
  id: string;
  institution_id: string;
  drive_id: string;
  rule_id: string;
  rule_version: number;
  evaluated_at: string;
  total_evaluated: number;
  eligible_count: number;
  not_eligible_count: number;
  created_at: string;
  created_by: string | null;
};

export type PlacementEligibilitySnapshot = {
  id: string;
  institution_id: string;
  drive_id: string;
  student_id: string;
  rule_version: number;
  eligible: boolean;
  reason_codes: string[];
  criteria_snapshot: Record<string, unknown>;
  academic_snapshot: Record<string, unknown>;
  evaluated_at: string;
  created_at: string;
};

export function eligibilityRuleAuditSnapshot(row: {
  drive_id: string;
  rule_version: number;
  programme_ids: string[];
  batch_ids: string[];
  semester_ids: string[];
  section_ids: string[];
  specialization_ids: string[];
}) {
  return {
    drive_id: row.drive_id,
    rule_version: row.rule_version,
    programme_ids: row.programme_ids,
    batch_ids: row.batch_ids,
    semester_ids: row.semester_ids,
    section_ids: row.section_ids,
    specialization_ids: row.specialization_ids,
  };
}

export const PLACEMENT_REGISTRATION_STATUSES = ["REGISTERED", "NOT_INTERESTED"] as const;
export type PlacementRegistrationStatus = (typeof PLACEMENT_REGISTRATION_STATUSES)[number];

export const PLACEMENT_REGISTRATION_STATUS_LABELS: Record<PlacementRegistrationStatus, string> = {
  REGISTERED: "Registered",
  NOT_INTERESTED: "Not interested",
};

export const PLACEMENT_REGISTRATION_AUDIT_ACTIONS = [
  "PLACEMENT_DRIVE_REGISTERED",
  "PLACEMENT_DRIVE_NOT_INTERESTED",
] as const;
export type PlacementRegistrationAuditAction = (typeof PLACEMENT_REGISTRATION_AUDIT_ACTIONS)[number];

export type PlacementRegistration = {
  id: string;
  institution_id: string;
  drive_id: string;
  student_id: string;
  eligibility_generation_id: string;
  status: PlacementRegistrationStatus;
  responded_at: string;
  created_at: string;
  updated_at: string;
};

export type PlacementRegistrationListItem = Pick<
  PlacementRegistration,
  "id" | "drive_id" | "student_id" | "status" | "responded_at" | "eligibility_generation_id"
> & {
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
  placement_drives?: {
    drive_code: string;
    title: string;
    placement_companies?: { company_name: string } | { company_name: string }[] | null;
  } | null;
};

export function registrationAuditSnapshot(row: {
  drive_id: string;
  student_id: string;
  eligibility_generation_id: string;
  status: string;
  responded_at: string;
}) {
  return {
    drive_id: row.drive_id,
    student_id: row.student_id,
    eligibility_generation_id: row.eligibility_generation_id,
    status: row.status,
    responded_at: row.responded_at,
  };
}

export const PLACEMENT_ATTENDANCE_STATUSES = ["PRESENT", "ABSENT"] as const;
export type PlacementAttendanceStatus = (typeof PLACEMENT_ATTENDANCE_STATUSES)[number];

export const PLACEMENT_ATTENDANCE_STATUS_LABELS: Record<PlacementAttendanceStatus, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
};

export const PLACEMENT_ATTENDANCE_AUDIT_ACTIONS = [
  "PLACEMENT_DRIVE_ATTENDANCE_MARKED",
  "PLACEMENT_DRIVE_ATTENDANCE_CORRECTED",
] as const;
export type PlacementAttendanceAuditAction = (typeof PLACEMENT_ATTENDANCE_AUDIT_ACTIONS)[number];

export type PlacementDriveAttendance = {
  id: string;
  institution_id: string;
  drive_id: string;
  student_id: string;
  registration_id: string;
  status: PlacementAttendanceStatus;
  marked_at: string;
  marked_by_user_id: string;
  remarks: string | null;
  created_at: string;
  updated_at: string;
  corrected?: boolean;
};

export type PlacementAttendanceListItem = Pick<
  PlacementDriveAttendance,
  | "id"
  | "drive_id"
  | "student_id"
  | "registration_id"
  | "status"
  | "marked_at"
  | "marked_by_user_id"
  | "remarks"
> & {
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
  placement_drives?: {
    drive_code: string;
    title: string;
    placement_companies?: { company_name: string } | { company_name: string }[] | null;
  } | null;
  placement_registrations?: {
    status: string;
  } | null;
};

export type PlacementAttendanceRosterItem = {
  registration_id: string;
  student_id: string;
  register_number: string;
  full_name: string;
  registration_status: "REGISTERED";
  attendance_id: string | null;
  attendance_status: PlacementAttendanceStatus | null;
  marked_at: string | null;
  marked_by_user_id: string | null;
  remarks: string | null;
};

export function attendanceAuditSnapshot(row: {
  attendance_id: string;
  drive_id: string;
  student_id: string;
  registration_id: string;
  status: string;
  marked_at: string;
  marked_by_user_id: string;
  remarks?: string | null;
}) {
  return {
    attendance_id: row.attendance_id,
    drive_id: row.drive_id,
    student_id: row.student_id,
    registration_id: row.registration_id,
    status: row.status,
    marked_at: row.marked_at,
    marked_by_user_id: row.marked_by_user_id,
    remarks: row.remarks ?? null,
  };
}
