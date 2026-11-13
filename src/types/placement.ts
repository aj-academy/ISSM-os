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
  company_address: string | null;
  status: PlacementCompanyStatus;
  contact_person_name: string | null;
  contact_person_role: string | null;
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
  | "company_address"
  | "contact_person_name"
  | "contact_person_role"
  | "contact_person_email"
  | "contact_person_mobile"
  | "internal_notes"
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

export const PLACEMENT_APPLICATION_AUDIENCES = ["RESTRICTED", "OPEN"] as const;
export type PlacementApplicationAudience = (typeof PLACEMENT_APPLICATION_AUDIENCES)[number];

export const PLACEMENT_APPLICATION_AUDIENCE_LABELS: Record<PlacementApplicationAudience, string> = {
  RESTRICTED: "Restricted",
  OPEN: "Open to Students",
};

export const PLACEMENT_JD_SOURCES = ["TYPED", "PDF"] as const;
export type PlacementJdSource = (typeof PLACEMENT_JD_SOURCES)[number];

export const PLACEMENT_JD_SOURCE_LABELS: Record<PlacementJdSource, string> = {
  TYPED: "Type JD",
  PDF: "Upload JD PDF",
};

export const PLACEMENT_APPLICATION_METHODS = ["ISSM", "COMPANY_FORM"] as const;
export type PlacementApplicationMethod = (typeof PLACEMENT_APPLICATION_METHODS)[number];

export const PLACEMENT_APPLICATION_METHOD_LABELS: Record<PlacementApplicationMethod, string> = {
  ISSM: "ISSM Application",
  COMPANY_FORM: "Company Application Form",
};

export const PLACEMENT_DOCUMENTS_BUCKET = "placement-documents";
export const PLACEMENT_JD_PDF_MAX_BYTES = 10 * 1024 * 1024;
export const PLACEMENT_JD_PDF_MIME = "application/pdf";
export const PLACEMENT_JD_SIGNED_URL_TTL_SECONDS = 120;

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
  jd_source?: PlacementJdSource;
  jd_pdf_storage_bucket?: string | null;
  jd_pdf_storage_path?: string | null;
  jd_pdf_file_name?: string | null;
  jd_pdf_mime_type?: string | null;
  jd_pdf_size_bytes?: number | null;
  employment_type: PlacementEmploymentType;
  ctc_min: number | string | null;
  ctc_max: number | string | null;
  ctc_currency: string;
  job_location: string;
  work_mode: PlacementWorkMode;
  application_audience?: PlacementApplicationAudience;
  application_method?: PlacementApplicationMethod;
  company_application_url?: string | null;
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
  "PLACEMENT_COMPANY_FORM_OPENED",
] as const;
export type PlacementRegistrationAuditAction = (typeof PLACEMENT_REGISTRATION_AUDIT_ACTIONS)[number];

export type PlacementRegistration = {
  id: string;
  institution_id: string;
  drive_id: string;
  student_id: string;
  eligibility_generation_id: string | null;
  status: PlacementRegistrationStatus;
  responded_at: string;
  company_form_opened_at?: string | null;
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

export const PLACEMENT_ASSESSMENT_TYPES = [
  "APTITUDE",
  "TECHNICAL",
  "CODING",
  "COMMUNICATION",
  "GROUP_DISCUSSION",
  "COMPANY_TEST",
  "OTHER",
] as const;
export type PlacementAssessmentType = (typeof PLACEMENT_ASSESSMENT_TYPES)[number];

export const PLACEMENT_ASSESSMENT_TYPE_LABELS: Record<PlacementAssessmentType, string> = {
  APTITUDE: "Aptitude",
  TECHNICAL: "Technical",
  CODING: "Coding",
  COMMUNICATION: "Communication",
  GROUP_DISCUSSION: "Group discussion",
  COMPANY_TEST: "Company test",
  OTHER: "Other",
};

export const PLACEMENT_ASSESSMENT_MODES = ["ONLINE", "OFFLINE", "HYBRID"] as const;
export type PlacementAssessmentMode = (typeof PLACEMENT_ASSESSMENT_MODES)[number];

export const PLACEMENT_ASSESSMENT_MODE_LABELS: Record<PlacementAssessmentMode, string> = {
  ONLINE: "Online",
  OFFLINE: "Offline",
  HYBRID: "Hybrid",
};

export const PLACEMENT_ASSESSMENT_SCORING_MODES = ["NUMERIC", "OUTCOME_ONLY"] as const;
export type PlacementAssessmentScoringMode = (typeof PLACEMENT_ASSESSMENT_SCORING_MODES)[number];

export const PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS: Record<
  PlacementAssessmentScoringMode,
  string
> = {
  NUMERIC: "Numeric",
  OUTCOME_ONLY: "Outcome only",
};

export const PLACEMENT_ASSESSMENT_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "COMPLETED",
  "RESULTS_DRAFT",
  "RESULTS_PUBLISHED",
  "CANCELLED",
] as const;
export type PlacementAssessmentStatus = (typeof PLACEMENT_ASSESSMENT_STATUSES)[number];

export const PLACEMENT_ASSESSMENT_STATUS_LABELS: Record<PlacementAssessmentStatus, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  RESULTS_DRAFT: "Results draft",
  RESULTS_PUBLISHED: "Results published",
  CANCELLED: "Cancelled",
};

export const PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES = ["REGISTERED", "PRESENT"] as const;
export type PlacementAssessmentParticipantSource =
  (typeof PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES)[number];

export const PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS: Record<
  PlacementAssessmentParticipantSource,
  string
> = {
  REGISTERED: "Registered students",
  PRESENT: "Present students",
};

export const PLACEMENT_ASSESSMENT_OUTCOMES = [
  "QUALIFIED",
  "NOT_QUALIFIED",
  "ABSENT",
  "RESULT_PENDING",
] as const;
export type PlacementAssessmentOutcome = (typeof PLACEMENT_ASSESSMENT_OUTCOMES)[number];

export const PLACEMENT_ASSESSMENT_OUTCOME_LABELS: Record<PlacementAssessmentOutcome, string> = {
  QUALIFIED: "Qualified",
  NOT_QUALIFIED: "Not qualified",
  ABSENT: "Absent",
  RESULT_PENDING: "Result pending",
};

export const PLACEMENT_ASSESSMENT_AUDIT_ACTIONS = [
  "PLACEMENT_ASSESSMENT_CREATED",
  "PLACEMENT_ASSESSMENT_UPDATED",
  "PLACEMENT_ASSESSMENT_SCHEDULED",
  "PLACEMENT_ASSESSMENT_COMPLETED",
  "PLACEMENT_ASSESSMENT_RESULTS_DRAFT",
  "PLACEMENT_ASSESSMENT_RESULTS_PUBLISHED",
  "PLACEMENT_ASSESSMENT_CANCELLED",
  "PLACEMENT_ASSESSMENT_PARTICIPANTS_GENERATED",
  "PLACEMENT_ASSESSMENT_RESULT_UPSERTED",
] as const;
export type PlacementAssessmentAuditAction = (typeof PLACEMENT_ASSESSMENT_AUDIT_ACTIONS)[number];

export type PlacementAssessment = {
  id: string;
  institution_id: string;
  drive_id: string;
  name: string;
  assessment_type: PlacementAssessmentType;
  assessment_mode: PlacementAssessmentMode;
  scoring_mode: PlacementAssessmentScoringMode;
  scheduled_at: string | null;
  max_marks: number | string | null;
  qualifying_marks: number | string | null;
  instructions: string | null;
  status: PlacementAssessmentStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementAssessmentListItem = Pick<
  PlacementAssessment,
  | "id"
  | "drive_id"
  | "name"
  | "assessment_type"
  | "assessment_mode"
  | "scoring_mode"
  | "scheduled_at"
  | "max_marks"
  | "qualifying_marks"
  | "status"
  | "created_at"
  | "updated_at"
>;

export type PlacementAssessmentParticipant = {
  id: string;
  institution_id: string;
  assessment_id: string;
  drive_id: string;
  student_id: string;
  source: PlacementAssessmentParticipantSource;
  created_at: string;
  created_by: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
};

export type PlacementAssessmentResult = {
  id: string;
  institution_id: string;
  assessment_id: string;
  participant_id: string;
  student_id: string;
  score: number | string | null;
  outcome: PlacementAssessmentOutcome;
  entered_by: string | null;
  entered_at: string;
  updated_by: string | null;
  updated_at: string;
  correction_reason: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
};

export type PlacementStudentAssessmentItem = {
  assessment_id: string;
  drive_id: string;
  name: string;
  assessment_type: PlacementAssessmentType;
  assessment_mode: PlacementAssessmentMode;
  scoring_mode: PlacementAssessmentScoringMode;
  scheduled_at: string | null;
  status: PlacementAssessmentStatus;
  score: number | string | null;
  outcome: PlacementAssessmentOutcome | null;
  drive_code: string;
  drive_title: string;
  company_name: string;
};

export function assessmentAuditSnapshot(row: {
  assessment_id: string;
  drive_id: string;
  name: string;
  assessment_type: string;
  assessment_mode: string;
  scoring_mode: string;
  status: string;
  scheduled_at?: string | null;
}) {
  return {
    assessment_id: row.assessment_id,
    drive_id: row.drive_id,
    name: row.name,
    assessment_type: row.assessment_type,
    assessment_mode: row.assessment_mode,
    scoring_mode: row.scoring_mode,
    status: row.status,
    scheduled_at: row.scheduled_at ?? null,
  };
}

export function assessmentResultAuditSnapshot(row: {
  result_id: string;
  assessment_id: string;
  student_id: string;
  participant_id: string;
  score?: number | string | null;
  outcome: string;
  correction_reason?: string | null;
}) {
  return {
    result_id: row.result_id,
    assessment_id: row.assessment_id,
    student_id: row.student_id,
    participant_id: row.participant_id,
    score: row.score ?? null,
    outcome: row.outcome,
    correction_reason: row.correction_reason ?? null,
  };
}

export const PLACEMENT_SELECTION_STAGE_TYPES = [
  "SHORTLIST",
  "GROUP_DISCUSSION",
  "TECHNICAL_ROUND",
  "HR_ROUND",
  "MANAGERIAL_ROUND",
  "CASE_DISCUSSION",
  "PRESENTATION",
  "OTHER",
] as const;
export type PlacementSelectionStageType = (typeof PLACEMENT_SELECTION_STAGE_TYPES)[number];

export const PLACEMENT_SELECTION_STAGE_TYPE_LABELS: Record<PlacementSelectionStageType, string> = {
  SHORTLIST: "Shortlist",
  GROUP_DISCUSSION: "Group discussion",
  TECHNICAL_ROUND: "Technical round",
  HR_ROUND: "HR round",
  MANAGERIAL_ROUND: "Managerial round",
  CASE_DISCUSSION: "Case discussion",
  PRESENTATION: "Presentation",
  OTHER: "Other",
};

export const PLACEMENT_SELECTION_STAGE_MODES = ["ONLINE", "OFFLINE", "HYBRID"] as const;
export type PlacementSelectionStageMode = (typeof PLACEMENT_SELECTION_STAGE_MODES)[number];

export const PLACEMENT_SELECTION_STAGE_MODE_LABELS: Record<PlacementSelectionStageMode, string> = {
  ONLINE: "Online",
  OFFLINE: "Offline",
  HYBRID: "Hybrid",
};

export const PLACEMENT_SELECTION_STAGE_STATUSES = [
  "DRAFT",
  "OPEN",
  "RESULTS_DRAFT",
  "RESULTS_PUBLISHED",
  "CLOSED",
  "CANCELLED",
] as const;
export type PlacementSelectionStageStatus = (typeof PLACEMENT_SELECTION_STAGE_STATUSES)[number];

export const PLACEMENT_SELECTION_STAGE_STATUS_LABELS: Record<
  PlacementSelectionStageStatus,
  string
> = {
  DRAFT: "Draft",
  OPEN: "Open",
  RESULTS_DRAFT: "Results draft",
  RESULTS_PUBLISHED: "Results published",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export const PLACEMENT_SELECTION_CANDIDATE_SOURCES = [
  "REGISTERED",
  "PRESENT",
  "ASSESSMENT_QUALIFIED",
  "PREVIOUS_STAGE",
  "COMPANY_SHORTLIST",
] as const;
export type PlacementSelectionCandidateSource =
  (typeof PLACEMENT_SELECTION_CANDIDATE_SOURCES)[number];

export const PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS: Record<
  PlacementSelectionCandidateSource,
  string
> = {
  REGISTERED: "Registered students",
  PRESENT: "Present students",
  ASSESSMENT_QUALIFIED: "Qualified from a published assessment",
  PREVIOUS_STAGE: "Qualified from the previous round",
  COMPANY_SHORTLIST: "Company shortlist",
};

export const PLACEMENT_SELECTION_DECISIONS = [
  "PENDING",
  "PROGRESSED",
  "NOT_PROGRESSED",
  "ON_HOLD",
  "ABSENT",
  "WITHDRAWN",
] as const;
export type PlacementSelectionDecisionValue = (typeof PLACEMENT_SELECTION_DECISIONS)[number];

export const PLACEMENT_SELECTION_DECISION_LABELS: Record<PlacementSelectionDecisionValue, string> = {
  PENDING: "Pending",
  PROGRESSED: "Progressed",
  NOT_PROGRESSED: "Not progressed",
  ON_HOLD: "On hold",
  ABSENT: "Absent",
  WITHDRAWN: "Withdrawn",
};

export function selectionDecisionLabelForStage(
  stageType: PlacementSelectionStageType,
  decision: PlacementSelectionDecisionValue,
) {
  if (stageType === "SHORTLIST") {
    if (decision === "PROGRESSED") return "Shortlisted";
    if (decision === "NOT_PROGRESSED") return "Not shortlisted";
  }
  if (stageType === "GROUP_DISCUSSION") {
    if (decision === "PROGRESSED") return "Qualified";
    if (decision === "NOT_PROGRESSED") return "Not qualified";
  }
  return PLACEMENT_SELECTION_DECISION_LABELS[decision];
}

export const PLACEMENT_SELECTION_AUDIT_ACTIONS = [
  "PLACEMENT_SELECTION_STAGE_CREATED",
  "PLACEMENT_SELECTION_STAGE_UPDATED",
  "PLACEMENT_SELECTION_STAGE_OPENED",
  "PLACEMENT_SELECTION_STAGE_RESULTS_DRAFT",
  "PLACEMENT_SELECTION_STAGE_RESULTS_PUBLISHED",
  "PLACEMENT_SELECTION_STAGE_CLOSED",
  "PLACEMENT_SELECTION_STAGE_CANCELLED",
  "PLACEMENT_SELECTION_CANDIDATES_GENERATED",
  "PLACEMENT_SELECTION_DECISION_UPSERTED",
] as const;
export type PlacementSelectionAuditAction = (typeof PLACEMENT_SELECTION_AUDIT_ACTIONS)[number];

export type PlacementSelectionStage = {
  id: string;
  institution_id: string;
  drive_id: string;
  stage_type: PlacementSelectionStageType;
  display_name: string;
  sequence_no: number;
  scheduled_at: string | null;
  stage_mode: PlacementSelectionStageMode | null;
  venue: string | null;
  instructions: string | null;
  status: PlacementSelectionStageStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementSelectionStageListItem = Pick<
  PlacementSelectionStage,
  | "id"
  | "drive_id"
  | "stage_type"
  | "display_name"
  | "sequence_no"
  | "scheduled_at"
  | "stage_mode"
  | "venue"
  | "status"
  | "created_at"
  | "updated_at"
>;

export type PlacementSelectionCandidate = {
  id: string;
  institution_id: string;
  stage_id: string;
  drive_id: string;
  student_id: string;
  source: PlacementSelectionCandidateSource;
  source_ref_id: string | null;
  gd_group_code: string | null;
  created_at: string;
  created_by: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
    campus?: string | null;
    specialization?: string | null;
  } | null;
};

export type PlacementSelectionDecision = {
  id: string;
  institution_id: string;
  stage_id: string;
  candidate_id: string;
  student_id: string;
  decision: PlacementSelectionDecisionValue;
  remarks: string | null;
  entered_by: string | null;
  entered_at: string;
  updated_by: string | null;
  updated_at: string;
  correction_reason: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
};

export type PlacementStudentSelectionItem = {
  stage_id: string;
  drive_id: string;
  display_name: string;
  stage_type: PlacementSelectionStageType;
  sequence_no: number;
  scheduled_at: string | null;
  stage_mode: PlacementSelectionStageMode | null;
  venue: string | null;
  status: PlacementSelectionStageStatus;
  decision: PlacementSelectionDecisionValue | null;
  gd_group_code: string | null;
  drive_code: string;
  drive_title: string;
  company_name: string;
};

export function selectionStageAuditSnapshot(row: {
  stage_id: string;
  drive_id: string;
  stage_type: string;
  display_name: string;
  sequence_no: number;
  status: string;
  scheduled_at?: string | null;
}) {
  return {
    stage_id: row.stage_id,
    drive_id: row.drive_id,
    stage_type: row.stage_type,
    display_name: row.display_name,
    sequence_no: row.sequence_no,
    status: row.status,
    scheduled_at: row.scheduled_at ?? null,
  };
}

export function selectionDecisionAuditSnapshot(row: {
  decision_id: string;
  stage_id: string;
  student_id: string;
  candidate_id: string;
  decision: string;
  correction_reason?: string | null;
}) {
  return {
    decision_id: row.decision_id,
    stage_id: row.stage_id,
    student_id: row.student_id,
    candidate_id: row.candidate_id,
    decision: row.decision,
    correction_reason: row.correction_reason ?? null,
  };
}

export const PLACEMENT_INTERVIEW_SESSION_STATUSES = ["DRAFT", "SCHEDULED", "CANCELLED"] as const;
export type PlacementInterviewSessionStatus = (typeof PLACEMENT_INTERVIEW_SESSION_STATUSES)[number];

export const PLACEMENT_INTERVIEW_SESSION_STATUS_LABELS: Record<
  PlacementInterviewSessionStatus,
  string
> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  CANCELLED: "Cancelled",
};

export const PLACEMENT_INTERVIEW_MODES = ["IN_PERSON", "ONLINE", "PHONE"] as const;
export type PlacementInterviewMode = (typeof PLACEMENT_INTERVIEW_MODES)[number];

export const PLACEMENT_INTERVIEW_MODE_LABELS: Record<PlacementInterviewMode, string> = {
  IN_PERSON: "In person",
  ONLINE: "Online",
  PHONE: "Phone",
};

export const PLACEMENT_INTERVIEW_PANELIST_TYPES = ["COMPANY", "INTERNAL", "EXTERNAL"] as const;
export type PlacementInterviewPanelistType = (typeof PLACEMENT_INTERVIEW_PANELIST_TYPES)[number];

export const PLACEMENT_INTERVIEW_PANELIST_TYPE_LABELS: Record<
  PlacementInterviewPanelistType,
  string
> = {
  COMPANY: "Company",
  INTERNAL: "Internal",
  EXTERNAL: "External",
};

export const PLACEMENT_INTERVIEW_APPOINTMENT_STATUSES = [
  "SCHEDULED",
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
  "SUPERSEDED",
] as const;
export type PlacementInterviewAppointmentStatus =
  (typeof PLACEMENT_INTERVIEW_APPOINTMENT_STATUSES)[number];

export const PLACEMENT_INTERVIEW_APPOINTMENT_STATUS_LABELS: Record<
  PlacementInterviewAppointmentStatus,
  string
> = {
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  NO_SHOW: "No show",
  CANCELLED: "Cancelled",
  SUPERSEDED: "Superseded",
};

export const PLACEMENT_INTERVIEW_RECOMMENDATIONS = [
  "NONE",
  "RECOMMEND_PROGRESS",
  "RECOMMEND_NOT_PROGRESS",
  "HOLD",
] as const;
export type PlacementInterviewRecommendation =
  (typeof PLACEMENT_INTERVIEW_RECOMMENDATIONS)[number];

export const PLACEMENT_INTERVIEW_RECOMMENDATION_LABELS: Record<
  PlacementInterviewRecommendation,
  string
> = {
  NONE: "None",
  RECOMMEND_PROGRESS: "Recommend progress",
  RECOMMEND_NOT_PROGRESS: "Recommend not progress",
  HOLD: "Hold",
};

export const PLACEMENT_INTERVIEW_AUDIT_ACTIONS = [
  "PLACEMENT_INTERVIEW_SESSION_CREATED",
  "PLACEMENT_INTERVIEW_SESSION_UPDATED",
  "PLACEMENT_INTERVIEW_SESSION_SCHEDULED",
  "PLACEMENT_INTERVIEW_SESSION_CANCELLED",
  "PLACEMENT_INTERVIEW_SESSION_DRAFT_DELETED",
  "PLACEMENT_INTERVIEW_PANELIST_UPSERTED",
  "PLACEMENT_INTERVIEW_PANELIST_DELETED",
  "PLACEMENT_INTERVIEW_APPOINTMENT_SCHEDULED",
  "PLACEMENT_INTERVIEW_APPOINTMENT_BULK_SCHEDULED",
  "PLACEMENT_INTERVIEW_APPOINTMENT_RESCHEDULED",
  "PLACEMENT_INTERVIEW_APPOINTMENT_CANCELLED",
  "PLACEMENT_INTERVIEW_ATTENDANCE_MARKED",
  "PLACEMENT_INTERVIEW_ATTENDANCE_CORRECTED",
  "PLACEMENT_INTERVIEW_FEEDBACK_UPSERTED",
] as const;
export type PlacementInterviewAuditAction = (typeof PLACEMENT_INTERVIEW_AUDIT_ACTIONS)[number];

export type PlacementInterviewSession = {
  id: string;
  institution_id: string;
  drive_id: string;
  stage_id: string;
  title: string | null;
  starts_at: string;
  ends_at: string;
  mode: PlacementInterviewMode;
  venue: string | null;
  meeting_url: string | null;
  joining_instructions: string | null;
  status: PlacementInterviewSessionStatus;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementInterviewPanelist = {
  id: string;
  institution_id: string;
  drive_id: string;
  stage_id: string;
  session_id: string;
  full_name: string;
  designation: string | null;
  organization: string | null;
  interviewer_type: PlacementInterviewPanelistType;
  email: string | null;
  phone: string | null;
  sort_order: number;
  created_at: string;
  created_by: string | null;
};

export type PlacementInterviewAppointment = {
  id: string;
  institution_id: string;
  drive_id: string;
  stage_id: string;
  session_id: string;
  candidate_id: string;
  student_id: string;
  scheduled_start_at: string;
  scheduled_end_at: string;
  sequence_no: number | null;
  status: PlacementInterviewAppointmentStatus;
  operational_notes: string | null;
  superseded_by_appointment_id: string | null;
  supersede_reason: string | null;
  overall_rating: number | null;
  technical_rating: number | null;
  communication_rating: number | null;
  problem_solving_rating: number | null;
  domain_rating: number | null;
  strengths: string | null;
  concerns: string | null;
  comments: string | null;
  recommendation: PlacementInterviewRecommendation;
  attendance_correction_reason: string | null;
  feedback_correction_reason: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
};

export type PlacementStudentInterviewScheduleItem = {
  id: string;
  drive_id: string;
  stage_id: string;
  session_id: string;
  scheduled_start_at: string;
  scheduled_end_at: string;
  status: PlacementInterviewAppointmentStatus;
  mode: PlacementInterviewMode;
  venue: string | null;
  meeting_url: string | null;
  joining_instructions: string | null;
  session_title: string | null;
  stage_display_name: string;
  stage_type: PlacementSelectionStageType;
};

export function interviewSessionAuditSnapshot(row: {
  session_id: string;
  drive_id: string;
  stage_id: string;
  status: string;
  mode: string;
  starts_at: string;
  ends_at: string;
}) {
  return {
    session_id: row.session_id,
    drive_id: row.drive_id,
    stage_id: row.stage_id,
    status: row.status,
    mode: row.mode,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
  };
}

export function interviewAppointmentAuditSnapshot(row: {
  appointment_id: string;
  session_id: string;
  stage_id: string;
  student_id: string;
  candidate_id: string;
  status: string;
  recommendation?: string | null;
}) {
  return {
    appointment_id: row.appointment_id,
    session_id: row.session_id,
    stage_id: row.stage_id,
    student_id: row.student_id,
    candidate_id: row.candidate_id,
    status: row.status,
    recommendation: row.recommendation ?? "NONE",
  };
}

export const PLACEMENT_FINAL_SELECTION_STATUSES = [
  "DRAFT",
  "RESULTS_DRAFT",
  "PUBLISHED",
  "CLOSED",
] as const;
export type PlacementFinalSelectionStatus = (typeof PLACEMENT_FINAL_SELECTION_STATUSES)[number];

export const PLACEMENT_FINAL_SELECTION_STATUS_LABELS: Record<
  PlacementFinalSelectionStatus,
  string
> = {
  DRAFT: "Draft",
  RESULTS_DRAFT: "Results draft",
  PUBLISHED: "Published",
  CLOSED: "Closed",
};

export const PLACEMENT_FINAL_SELECTION_RESULT_STATUSES = [
  "SELECTED",
  "NOT_SELECTED",
  "WAITLISTED",
  "WITHDRAWN",
] as const;
export type PlacementFinalSelectionResultStatus =
  (typeof PLACEMENT_FINAL_SELECTION_RESULT_STATUSES)[number];

export const PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS: Record<
  PlacementFinalSelectionResultStatus,
  string
> = {
  SELECTED: "Cleared",
  NOT_SELECTED: "Not Cleared",
  WAITLISTED: "Waitlisted",
  WITHDRAWN: "Withdrawn",
};

export const PLACEMENT_FINAL_SELECTION_AUDIT_ACTIONS = [
  "PLACEMENT_FINAL_SELECTION_CREATED",
  "PLACEMENT_FINAL_SELECTION_RESULTS_DRAFT",
  "PLACEMENT_FINAL_SELECTION_PUBLISHED",
  "PLACEMENT_FINAL_SELECTION_CLOSED",
  "PLACEMENT_FINAL_SELECTION_UPDATED",
  "PLACEMENT_FINAL_SELECTION_RESULT_CREATED",
  "PLACEMENT_FINAL_SELECTION_RESULT_UPDATED",
  "PLACEMENT_FINAL_SELECTION_RESULT_DELETED",
  "PLACEMENT_FINAL_SELECTION_RESULT_CORRECTED",
  "PLACEMENT_FINAL_SELECTION_WAITLIST_CONVERTED",
] as const;
export type PlacementFinalSelectionAuditAction =
  (typeof PLACEMENT_FINAL_SELECTION_AUDIT_ACTIONS)[number];

export type PlacementFinalSelection = {
  id: string;
  institution_id: string;
  drive_id: string;
  status: PlacementFinalSelectionStatus;
  published_at: string | null;
  published_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  created?: boolean;
};

export type PlacementFinalSelectionResult = {
  id: string;
  institution_id: string;
  final_selection_id: string;
  drive_id: string;
  student_id: string;
  source_stage_id: string | null;
  source_candidate_id: string | null;
  status: PlacementFinalSelectionResultStatus;
  selected_role: string | null;
  selected_location: string | null;
  selection_date: string | null;
  remarks: string | null;
  correction_reason: string | null;
  corrected_at: string | null;
  corrected_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementFinalSelectionPoolItem = {
  candidate_id: string;
  student_id: string;
  stage_id: string | null;
  drive_id: string;
  p7_decision: string;
  register_number: string;
  full_name: string;
  result_id: string | null;
  result_status: PlacementFinalSelectionResultStatus | null;
  attendance_status?: string | null;
  latest_round_name?: string | null;
  latest_round_decision?: string | null;
  campus?: string | null;
  specialization?: string | null;
};

export type PlacementFinalSelectionResultIdentifier = {
  result_id: string;
  student_id: string;
  candidate_id: string | null;
  status: PlacementFinalSelectionResultStatus;
  register_number: string;
  full_name: string;
};

export type PlacementStudentFinalSelectionItem = {
  id: string;
  drive_id: string;
  status: PlacementFinalSelectionResultStatus;
  role: string;
  location: string;
  selection_date: string | null;
  final_selection_status: Extract<PlacementFinalSelectionStatus, "PUBLISHED" | "CLOSED">;
  published_at: string | null;
  company_id: string;
  company_name: string;
  drive_title: string;
  drive_job_role: string;
  drive_job_location: string;
};

export function finalSelectionAuditSnapshot(row: {
  final_selection_id: string;
  drive_id: string;
  status: string;
}) {
  return {
    final_selection_id: row.final_selection_id,
    drive_id: row.drive_id,
    status: row.status,
  };
}

export function finalSelectionResultAuditSnapshot(row: {
  result_id: string;
  final_selection_id: string;
  drive_id: string;
  student_id: string;
  source_candidate_id: string | null;
  status: string;
}) {
  return {
    result_id: row.result_id,
    final_selection_id: row.final_selection_id,
    drive_id: row.drive_id,
    student_id: row.student_id,
    source_candidate_id: row.source_candidate_id,
    status: row.status,
  };
}

// ---------------------------------------------------------------------------
// Phase 10 — Placement Offers
// ---------------------------------------------------------------------------

export const PLACEMENT_OFFER_STATUSES = [
  "DRAFT",
  "READY_TO_PUBLISH",
  "PUBLISHED",
  "ACCEPTED",
  "DECLINED",
  "WITHDRAWN",
  "EXPIRED",
] as const;
export type PlacementOfferStatus = (typeof PLACEMENT_OFFER_STATUSES)[number];

export const PLACEMENT_OFFER_STATUS_LABELS: Record<PlacementOfferStatus, string> = {
  DRAFT: "Draft",
  READY_TO_PUBLISH: "Ready to publish",
  PUBLISHED: "Published",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
};

/** Offer-level employment types (different from drive-level; includes INTERNSHIP_WITH_PPO + OTHER). */
export const PLACEMENT_OFFER_EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "INTERNSHIP",
  "INTERNSHIP_WITH_PPO",
  "APPRENTICESHIP",
  "CONTRACT",
  "OTHER",
] as const;
export type PlacementOfferEmploymentType = (typeof PLACEMENT_OFFER_EMPLOYMENT_TYPES)[number];

export const PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS: Record<PlacementOfferEmploymentType, string> = {
  FULL_TIME: "Full time",
  INTERNSHIP: "Internship",
  INTERNSHIP_WITH_PPO: "Internship with PPO",
  APPRENTICESHIP: "Apprenticeship",
  CONTRACT: "Contract",
  OTHER: "Other",
};

export const PLACEMENT_OFFER_DECLINE_REASON_CODES = [
  "ACCEPTED_ANOTHER_OFFER",
  "COMPENSATION",
  "LOCATION",
  "ROLE_MISMATCH",
  "HIGHER_STUDIES",
  "PERSONAL_REASON",
  "OTHER",
] as const;
export type PlacementOfferDeclineReasonCode = (typeof PLACEMENT_OFFER_DECLINE_REASON_CODES)[number];

export const PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS: Record<
  PlacementOfferDeclineReasonCode,
  string
> = {
  ACCEPTED_ANOTHER_OFFER: "Accepted another offer",
  COMPENSATION: "Compensation",
  LOCATION: "Location",
  ROLE_MISMATCH: "Role mismatch",
  HIGHER_STUDIES: "Higher studies",
  PERSONAL_REASON: "Personal reason",
  OTHER: "Other",
};

export const PLACEMENT_OFFER_AUDIT_ACTIONS = [
  "PLACEMENT_OFFER_CREATED",
  "PLACEMENT_OFFER_DRAFT_UPDATED",
  "PLACEMENT_OFFER_READY_TO_PUBLISH",
  "PLACEMENT_OFFER_REVERTED_TO_DRAFT",
  "PLACEMENT_OFFER_PUBLISHED",
  "PLACEMENT_OFFER_ACCEPTED",
  "PLACEMENT_OFFER_DECLINED",
  "PLACEMENT_OFFER_WITHDRAWN",
  "PLACEMENT_OFFER_CORRECTED",
  "PLACEMENT_OFFER_EXPIRED",
] as const;
export type PlacementOfferAuditAction = (typeof PLACEMENT_OFFER_AUDIT_ACTIONS)[number];

export const PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES = [
  "PHONE",
  "WHATSAPP",
  "EMAIL",
  "IN_PERSON",
  "COMPANY_CONFIRMATION",
  "OTHER",
] as const;
export type PlacementOfferDecisionConfirmationSource =
  (typeof PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES)[number];

export const PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCE_LABELS: Record<
  PlacementOfferDecisionConfirmationSource,
  string
> = {
  PHONE: "Phone",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  IN_PERSON: "In person",
  COMPANY_CONFIRMATION: "Company confirmation",
  OTHER: "Other",
};

/** Display lifecycle for unified Offers & Joining board (calculated, not a DB enum). */
export type PlacementOffersJoiningDisplayOfferStatus =
  | "AWAITING_OFFER"
  | "DRAFT"
  | "READY_TO_PUBLISH"
  | "ISSUED"
  | "ACCEPTED"
  | "DECLINED"
  | "WITHDRAWN"
  | "EXPIRED";

export type PlacementOffer = {
  id: string;
  institution_id: string;
  final_selection_result_id: string;
  drive_id: string;
  company_id: string;
  student_id: string;
  offered_role: string;
  offered_location: string | null;
  employment_type: PlacementOfferEmploymentType;
  currency: string;
  annual_ctc: number | null;
  fixed_compensation: number | null;
  variable_compensation: number | null;
  stipend: number | null;
  offer_date: string | null;
  acceptance_deadline: string | null;
  expected_joining_date: string | null;
  offer_letter_reference: string | null;
  status: PlacementOfferStatus;
  decline_reason_code: PlacementOfferDeclineReasonCode | null;
  decline_reason_text: string | null;
  student_decision_at: string | null;
  decision_confirmation_source?: PlacementOfferDecisionConfirmationSource | null;
  decision_confirmation_reference?: string | null;
  decision_notes?: string | null;
  published_at: string | null;
  published_by: string | null;
  withdrawn_at: string | null;
  withdrawn_by: string | null;
  withdrawal_reason: string | null;
  correction_reason: string | null;
  corrected_at: string | null;
  corrected_by: string | null;
  staff_remarks: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  register_number?: string;
  full_name?: string;
  company_name?: string;
  drive_title?: string;
};

/** Institution-scoped board row: one Cleared final-selection result ± offer ± joining. */
export type PlacementOffersJoiningBoardRow = {
  final_selection_result_id: string;
  student_id: string;
  drive_id: string;
  company_id: string;
  final_result_status: "SELECTED";
  final_selection_header_status: string;
  is_actionable: boolean;
  company_name: string;
  drive_title: string;
  hiring_role: string;
  register_number: string;
  full_name: string;
  campus: string | null;
  specialization: string | null;
  offer_id: string | null;
  offer_status: PlacementOfferStatus | null;
  offered_role: string | null;
  offered_location: string | null;
  employment_type: PlacementOfferEmploymentType | null;
  annual_ctc: number | null;
  fixed_compensation: number | null;
  variable_compensation: number | null;
  stipend: number | null;
  offer_date: string | null;
  acceptance_deadline: string | null;
  expected_joining_date: string | null;
  offer_letter_reference: string | null;
  staff_remarks: string | null;
  student_decision_at: string | null;
  decline_reason_code: PlacementOfferDeclineReasonCode | null;
  decline_reason_text: string | null;
  decision_confirmation_source: PlacementOfferDecisionConfirmationSource | null;
  decision_confirmation_reference: string | null;
  decision_notes: string | null;
  published_at: string | null;
  joining_id: string | null;
  joining_status: PlacementJoiningStatus | null;
  actual_joining_date: string | null;
  joining_reference: string | null;
  joining_remarks: string | null;
  not_joined_reason: PlacementNotJoinedReason | null;
  not_joined_reason_text: string | null;
  finalized_at: string | null;
};

export type PlacementOfferIdentifier = {
  offer_id: string;
  student_id: string;
  status: PlacementOfferStatus;
  register_number: string;
  full_name: string;
};

/** Student-safe offer projection — excludes staff_remarks, correction_*, *_by actor columns, created_by. */
export type PlacementStudentOfferItem = {
  id: string;
  final_selection_result_id: string;
  drive_id: string;
  company_id: string;
  status: PlacementOfferStatus;
  offered_role: string;
  offered_location: string | null;
  employment_type: PlacementOfferEmploymentType;
  currency: string;
  annual_ctc: number | null;
  fixed_compensation: number | null;
  variable_compensation: number | null;
  stipend: number | null;
  offer_date: string | null;
  acceptance_deadline: string | null;
  expected_joining_date: string | null;
  offer_letter_reference: string | null;
  decline_reason_code: PlacementOfferDeclineReasonCode | null;
  decline_reason_text: string | null;
  student_decision_at: string | null;
  published_at: string | null;
  withdrawn_at: string | null;
  withdrawal_reason: string | null;
  company_name: string;
  drive_title: string;
};

export function offerAuditSnapshot(row: {
  offer_id: string;
  drive_id: string;
  student_id: string;
  status: string;
  final_selection_result_id: string;
}) {
  return {
    offer_id: row.offer_id,
    drive_id: row.drive_id,
    student_id: row.student_id,
    status: row.status,
    final_selection_result_id: row.final_selection_result_id,
  };
}

// ---------------------------------------------------------------------------
// Phase 11 — Placement Joinings
// ---------------------------------------------------------------------------

export const PLACEMENT_JOINING_STATUSES = [
  "AWAITING_JOINING",
  "JOINED",
  "NOT_JOINED",
] as const;
export type PlacementJoiningStatus = (typeof PLACEMENT_JOINING_STATUSES)[number];

export const PLACEMENT_JOINING_STATUS_LABELS: Record<PlacementJoiningStatus, string> = {
  AWAITING_JOINING: "Awaiting Joining",
  JOINED: "Joined",
  NOT_JOINED: "Not Joined",
};

export const PLACEMENT_NOT_JOINED_REASONS = [
  "STUDENT_WITHDREW",
  "COMPANY_WITHDREW",
  "DID_NOT_REPORT",
  "JOINING_DATE_LAPSED",
  "HIGHER_STUDIES",
  "ACCEPTED_ANOTHER_OPPORTUNITY",
  "PERSONAL_REASON",
  "OTHER",
] as const;
export type PlacementNotJoinedReason = (typeof PLACEMENT_NOT_JOINED_REASONS)[number];

export const PLACEMENT_NOT_JOINED_REASON_LABELS: Record<PlacementNotJoinedReason, string> = {
  STUDENT_WITHDREW: "Student withdrew",
  COMPANY_WITHDREW: "Company withdrew",
  DID_NOT_REPORT: "Did not report",
  JOINING_DATE_LAPSED: "Joining date lapsed",
  HIGHER_STUDIES: "Higher studies",
  ACCEPTED_ANOTHER_OPPORTUNITY: "Accepted another opportunity",
  PERSONAL_REASON: "Personal reason",
  OTHER: "Other",
};

export const PLACEMENT_JOINING_AUDIT_ACTIONS = [
  "PLACEMENT_JOINING_CREATED",
  "PLACEMENT_JOINING_AWAITING_UPDATED",
  "PLACEMENT_JOINING_FINALIZED_JOINED",
  "PLACEMENT_JOINING_FINALIZED_NOT_JOINED",
  "PLACEMENT_JOINING_CORRECTED",
] as const;
export type PlacementJoiningAuditAction = (typeof PLACEMENT_JOINING_AUDIT_ACTIONS)[number];

export type PlacementJoining = {
  id: string;
  institution_id: string;
  offer_id: string;
  drive_id: string;
  company_id: string;
  student_id: string;
  status: PlacementJoiningStatus;
  employee_id: string | null;
  joining_reference: string | null;
  remarks: string | null;
  actual_joining_date: string | null;
  not_joined_reason: PlacementNotJoinedReason | null;
  not_joined_reason_text: string | null;
  finalized_at: string | null;
  finalized_by: string | null;
  correction_reason: string | null;
  corrected_at: string | null;
  corrected_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  expected_joining_date?: string | null;
  register_number?: string;
  full_name?: string;
  company_name?: string;
  drive_title?: string;
  offered_role?: string;
};

/** Student-safe joining projection — excludes finalized_by, corrected_*, created_by, updated_by, remarks. */
export type PlacementStudentJoiningItem = {
  id: string;
  offer_id: string;
  drive_id: string;
  company_id: string;
  status: PlacementJoiningStatus;
  actual_joining_date: string | null;
  not_joined_reason: PlacementNotJoinedReason | null;
  not_joined_reason_text: string | null;
  employee_id: string | null;
  joining_reference: string | null;
  created_at: string;
  updated_at: string;
  expected_joining_date: string | null;
  company_name: string;
  drive_title: string;
};

export function joiningAuditSnapshot(row: {
  joining_id: string;
  offer_id: string;
  drive_id: string;
  student_id: string;
  status: string;
}) {
  return {
    joining_id: row.joining_id,
    offer_id: row.offer_id,
    drive_id: row.drive_id,
    student_id: row.student_id,
    status: row.status,
  };
}

// ---------------------------------------------------------------------------
// Offer letter receipt / upload metadata
// ---------------------------------------------------------------------------

export type PlacementOfferLetterDocument = {
  id: string;
  institution_id: string;
  offer_id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploaded_at: string;
  replaced_at: string | null;
  is_current: boolean;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Drive outcome roster — ALL registered students for a drive with outcome
// ---------------------------------------------------------------------------

/**
 * Represents a single row in the Offers & Joining roster for a specific drive.
 * Unlike PlacementOffersJoiningBoardRow (SELECTED-only), this includes ALL
 * REGISTERED participants so the page can show Cleared / Not Cleared / Pending tabs.
 */
export type PlacementDriveOutcomeRosterRow = {
  // Registration
  registration_id: string;
  student_id: string;
  drive_id: string;
  company_id: string;
  company_name: string;
  drive_title: string;
  hiring_role: string;
  // Student identity
  full_name: string;
  register_number: string;
  department: string | null; // specialization ?? campus
  campus: string | null;
  specialization: string | null;
  // Final selection result
  final_selection_result_id: string | null;
  final_result_status: PlacementFinalSelectionResultStatus | null;
  final_selection_header_status: string | null;
  /** True when SELECTED and final selection header is PUBLISHED or CLOSED. */
  is_actionable: boolean;
  // Offer — all core fields mirrored from placement_offers
  offer_id: string | null;
  offer_status: PlacementOfferStatus | null;
  offered_role: string | null;
  offered_location: string | null;
  employment_type: PlacementOfferEmploymentType | null;
  annual_ctc: number | null;
  fixed_compensation: number | null;
  variable_compensation: number | null;
  stipend: number | null;
  offer_date: string | null;
  acceptance_deadline: string | null;
  expected_joining_date: string | null;
  offer_letter_reference: string | null;
  staff_remarks: string | null;
  student_decision_at: string | null;
  decline_reason_code: PlacementOfferDeclineReasonCode | null;
  decline_reason_text: string | null;
  decision_confirmation_source: PlacementOfferDecisionConfirmationSource | null;
  decision_confirmation_reference: string | null;
  decision_notes: string | null;
  published_at: string | null;
  // Offer letter receipt metadata (from migration columns; null before migration applied)
  offer_letter_received_at: string | null;
  offer_letter_received_by: string | null;
  offer_letter_storage_path: string | null;
  offer_letter_storage_bucket: string | null;
  offer_letter_file_name: string | null;
  offer_letter_mime_type: string | null;
  offer_letter_size_bytes: number | null;
  offer_letter_uploaded_at: string | null;
  offer_letter_uploaded_by: string | null;
  // Joining
  joining_id: string | null;
  joining_status: PlacementJoiningStatus | null;
  actual_joining_date: string | null;
  joining_reference: string | null;
  joining_remarks: string | null;
  not_joined_reason: PlacementNotJoinedReason | null;
  not_joined_reason_text: string | null;
  finalized_at: string | null;
};

/**
 * Categorise a roster row for TAB display purposes.
 *
 * Cleared     = SELECTED AND header is PUBLISHED or CLOSED (is_actionable).
 * Not Cleared = NOT_SELECTED | WAITLISTED | WITHDRAWN.
 * Pending     = no result row OR SELECTED under DRAFT/RESULTS_DRAFT (Draft Cleared).
 */
export function rosterRowCategory(
  row: Pick<PlacementDriveOutcomeRosterRow, "final_result_status" | "final_selection_header_status">,
): "Cleared" | "Not Cleared" | "Pending" {
  if (
    row.final_result_status === "NOT_SELECTED" ||
    row.final_result_status === "WAITLISTED" ||
    row.final_result_status === "WITHDRAWN"
  ) {
    return "Not Cleared";
  }
  if (
    row.final_result_status === "SELECTED" &&
    row.final_selection_header_status &&
    ["PUBLISHED", "CLOSED"].includes(row.final_selection_header_status)
  ) {
    return "Cleared";
  }
  // SELECTED + DRAFT/RESULTS_DRAFT header, or no result at all → Pending
  return "Pending";
}

/** True when Final Result is SELECTED but the header is not yet published/closed. */
export function isDraftClearedRosterRow(
  row: Pick<PlacementDriveOutcomeRosterRow, "final_result_status" | "final_selection_header_status">,
): boolean {
  return (
    row.final_result_status === "SELECTED" &&
    !!row.final_selection_header_status &&
    ["DRAFT", "RESULTS_DRAFT"].includes(row.final_selection_header_status)
  );
}

/**
 * Final Result column label.
 * Distinguishes Draft Cleared (view-only) from Published Cleared (Manage).
 */
export function rosterFinalResultLabel(
  row: Pick<PlacementDriveOutcomeRosterRow, "final_result_status" | "final_selection_header_status">,
): "Cleared" | "Draft Cleared" | "Not Cleared" | "Pending" {
  const category = rosterRowCategory(row);
  if (category === "Cleared") return "Cleared";
  if (category === "Not Cleared") return "Not Cleared";
  if (isDraftClearedRosterRow(row)) return "Draft Cleared";
  return "Pending";
}

/**
 * Returns the UI label for the Offer Letter column.
 * Received ONLY if receipt metadata exists (offer_letter_received_at set);
 * — (dash) when not cleared/actionable; Awaiting otherwise.
 */
export function rosterOfferLetterLabel(
  row: Pick<
    PlacementDriveOutcomeRosterRow,
    | "final_result_status"
    | "is_actionable"
    | "offer_letter_received_at"
    | "offer_letter_storage_path"
    | "offer_letter_reference"
    | "offer_id"
  >,
): "Received" | "Awaiting" | "—" {
  if (row.final_result_status !== "SELECTED") return "—";
  if (!row.is_actionable) return "—";
  // Receipt confirmed by explicit metadata only (spec: must not infer from offer_letter_reference alone)
  if (row.offer_letter_received_at) return "Received";
  if (row.offer_letter_storage_path) return "Received";
  // offer_letter_reference alone is NOT sufficient per spec
  return "Awaiting";
}

/**
 * Returns the UI label for the Acceptance column.
 */
export function rosterAcceptanceLabel(
  row: Pick<PlacementDriveOutcomeRosterRow, "offer_status" | "is_actionable">,
): "Awaiting" | "Accepted" | "Declined" | "—" {
  if (!row.offer_status) return "—";
  if (row.offer_status === "ACCEPTED") return "Accepted";
  if (row.offer_status === "DECLINED") return "Declined";
  if (row.offer_status === "PUBLISHED" || row.offer_status === "DRAFT" || row.offer_status === "READY_TO_PUBLISH") {
    return "Awaiting";
  }
  return "—";
}

/**
 * Returns the UI label for the Joining column.
 */
export function rosterJoiningLabel(
  row: Pick<PlacementDriveOutcomeRosterRow, "joining_status" | "offer_status">,
): "Awaiting" | "Joined" | "Not Joined" | "—" {
  if (!row.joining_status) {
    // Not started yet, N/A if offer not accepted
    return "—";
  }
  if (row.joining_status === "AWAITING_JOINING") return "Awaiting";
  if (row.joining_status === "JOINED") return "Joined";
  if (row.joining_status === "NOT_JOINED") return "Not Joined";
  return "—";
}
