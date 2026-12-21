export const ADMISSIONS_STAFF_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
  "APPLICATION_REVIEWER",
  "SELECTION_COORDINATOR",
  "PANEL_MEMBER",
  "MARKETING_USER",
  "VENDOR_USER",
  "ADMISSIONS_AUDITOR",
] as const;

export type AdmissionsStaffRole = (typeof ADMISSIONS_STAFF_ROLES)[number];

export const ADMISSIONS_STAFF_ROLE_LABELS: Record<AdmissionsStaffRole, string> = {
  ADMISSIONS_ADMIN: "Admissions Admin",
  ADMISSIONS_MANAGER: "Admissions Manager",
  COUNSELLOR: "Counsellor",
  APPLICATION_REVIEWER: "Application Reviewer",
  SELECTION_COORDINATOR: "Selection Coordinator",
  PANEL_MEMBER: "Interview Panel Member",
  MARKETING_USER: "Marketing User",
  VENDOR_USER: "Vendor User",
  ADMISSIONS_AUDITOR: "Admissions Auditor",
};

/**
 * Explicit capability intent for each staff role.
 * ACTIVE membership alone opens the Admissions shell + reports view;
 * write capabilities still require the role arrays below / authz helpers.
 *
 * Reserved / intentionally narrow roles (no writer arrays today):
 * - SELECTION_COORDINATOR — reserved; no selection/offer write grant yet
 * - MARKETING_USER — reserved read/navigate; no CRM write
 * - VENDOR_USER — reserved; must not see full Lead CRM internals
 * - ADMISSIONS_AUDITOR — reserved read/audit; no lifecycle writes
 */
export const ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES: Record<AdmissionsStaffRole, string> = {
  ADMISSIONS_ADMIN: "Full setup, lead-ops, pipeline, selection→handover (not team invite).",
  ADMISSIONS_MANAGER: "Setup, lead-ops, pipeline, selection→handover (not team invite).",
  COUNSELLOR: "Lead CRM write + application create/schedule; no selection/offer/confirm.",
  APPLICATION_REVIEWER: "Applications, document verify, eligibility, interview manage.",
  SELECTION_COORDINATOR: "Reserved — no write matrix yet (read/shell only if ACTIVE).",
  PANEL_MEMBER: "Evaluate assigned interviews only.",
  MARKETING_USER: "Reserved — no write matrix (read/shell only if ACTIVE).",
  VENDOR_USER: "Reserved — no write matrix; must not receive Lead CRM internals.",
  ADMISSIONS_AUDITOR: "Reserved — audit/read intent; no lifecycle writes.",
};

export const ADMISSIONS_MEMBERSHIP_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type AdmissionsMembershipStatus = (typeof ADMISSIONS_MEMBERSHIP_STATUSES)[number];

export const ADMISSIONS_MEMBERSHIP_STATUS_LABELS: Record<AdmissionsMembershipStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  SUSPENDED: "Suspended",
};

/** Operational roles offered on Add Staff invite (existing enum subset). */
export const ADMISSIONS_PROVISIONABLE_STAFF_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
  "APPLICATION_REVIEWER",
  "PANEL_MEMBER",
] as const;
export type AdmissionsProvisionableStaffRole =
  (typeof ADMISSIONS_PROVISIONABLE_STAFF_ROLES)[number];

export const ADMISSIONS_STAFF_AUDIT_ACTIONS = [
  "ADMISSIONS_STAFF_INVITED",
  "ADMISSIONS_STAFF_ASSIGNED",
  "ADMISSIONS_STAFF_ROLE_CHANGED",
  "ADMISSIONS_STAFF_STATUS_CHANGED",
  "ADMISSIONS_MODULE_ACCESS_GRANTED",
  "ADMISSIONS_MODULE_ACCESS_REVOKED",
  "ADMISSIONS_STAFF_PASSWORD_RESET_SENT",
  "ADMISSIONS_MEMBERSHIP_REMOVED",
] as const;
export type AdmissionsStaffAuditAction = (typeof ADMISSIONS_STAFF_AUDIT_ACTIONS)[number];

/** Reason recorded on lead/task reassignment when clearing ownership before membership removal. */
export const ADMISSIONS_STAFF_REMOVAL_REASON = "STAFF_REMOVAL" as const;

export type AdmissionsStaffHistoryItem = {
  id: string;
  action: string;
  created_at: string;
  actor_user_id: string | null;
  actor_name: string | null;
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
};

export type AdmissionsStaffMembership = {
  id: string;
  institution_id: string;
  user_id: string;
  role_code: AdmissionsStaffRole;
  status: AdmissionsMembershipStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionsStaffMembershipListItem = AdmissionsStaffMembership & {
  full_name: string;
  email: string;
  user_status: string;
  /** Active workload leads (NEW/CONTACTED/FOLLOW_UP/QUALIFIED). Optional for compact team table. */
  assigned_lead_count?: number;
};

export type AdmissionsStaffStatusCounts = {
  total: number;
  active: number;
  suspended: number;
  inactive: number;
};

export type AdmissionsStaffActiveWorkCounts = {
  assignedLeads: number;
  openFollowUps: number;
  openTasks: number;
  applications: number;
  counsellingSessions: number;
  feeDiscussions: number;
  activePanelAssignments: number;
};

export function admissionsStaffActiveWorkTotal(counts: AdmissionsStaffActiveWorkCounts): number {
  return (
    counts.assignedLeads +
    counts.openFollowUps +
    counts.openTasks +
    counts.applications +
    counts.counsellingSessions +
    counts.feeDiscussions +
    counts.activePanelAssignments
  );
}

export type AdmissionsEligibleUser = {
  id: string;
  full_name: string;
  email: string;
  status: string;
};

export type AdmissionsListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: AdmissionsMembershipStatus | "ALL";
};

export function admissionsMembershipAuditSnapshot(row: {
  id: string;
  user_id: string;
  role_code: string;
  status: string;
}) {
  return {
    membership_id: row.id,
    user_id: row.user_id,
    role_code: row.role_code,
    status: row.status,
  };
}

export function isAdmissionsStaffRole(value: string): value is AdmissionsStaffRole {
  return (ADMISSIONS_STAFF_ROLES as readonly string[]).includes(value);
}

export const ADMISSIONS_SETUP_MANAGER_ROLES = ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER"] as const;
export type AdmissionsSetupManagerRole = (typeof ADMISSIONS_SETUP_MANAGER_ROLES)[number];

export function isAdmissionsSetupManagerRole(
  value: string | null | undefined,
): value is AdmissionsSetupManagerRole {
  return (
    !!value &&
    (ADMISSIONS_SETUP_MANAGER_ROLES as readonly string[]).includes(value)
  );
}

export const ADMISSION_CYCLE_STATUSES = ["DRAFT", "ACTIVE", "CLOSED", "ARCHIVED"] as const;
export type AdmissionCycleStatus = (typeof ADMISSION_CYCLE_STATUSES)[number];

export const ADMISSION_CYCLE_STATUS_LABELS: Record<AdmissionCycleStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  CLOSED: "Closed",
  ARCHIVED: "Archived",
};

export const ADMISSION_INTAKE_STATUSES = ["DRAFT", "ACTIVE", "CLOSED", "ARCHIVED"] as const;
export type AdmissionIntakeStatus = (typeof ADMISSION_INTAKE_STATUSES)[number];

export const ADMISSION_INTAKE_STATUS_LABELS: Record<AdmissionIntakeStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  CLOSED: "Closed",
  ARCHIVED: "Archived",
};

export const ADMISSION_PROGRAM_OFFERING_STATUSES = [
  "DRAFT",
  "OPEN",
  "PAUSED",
  "CLOSED",
  "ARCHIVED",
] as const;
export type AdmissionProgramOfferingStatus =
  (typeof ADMISSION_PROGRAM_OFFERING_STATUSES)[number];

export const ADMISSION_PROGRAM_OFFERING_STATUS_LABELS: Record<
  AdmissionProgramOfferingStatus,
  string
> = {
  DRAFT: "Draft",
  OPEN: "Open",
  PAUSED: "Paused",
  CLOSED: "Closed",
  ARCHIVED: "Archived",
};

export type AdmissionCycle = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  academic_year_label: string;
  starts_on: string | null;
  ends_on: string | null;
  status: AdmissionCycleStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionIntake = {
  id: string;
  institution_id: string;
  admission_cycle_id: string;
  code: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  status: AdmissionIntakeStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionProgramOffering = {
  id: string;
  institution_id: string;
  admission_intake_id: string;
  programme_id: string;
  application_opens_at: string | null;
  application_closes_at: string | null;
  seat_capacity: number | null;
  waitlist_capacity: number | null;
  status: AdmissionProgramOfferingStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionProgramOfferingListItem = AdmissionProgramOffering & {
  programme_code: string;
  programme_name: string;
};

export type CanonicalProgrammeOption = {
  id: string;
  code: string;
  name: string;
  status: string;
};

export type AdmissionMastersListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: string;
};

export const ADMISSION_CYCLE_TRANSITIONS: Record<
  AdmissionCycleStatus,
  AdmissionCycleStatus[]
> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["CLOSED"],
  CLOSED: ["ARCHIVED"],
  ARCHIVED: [],
};

export const ADMISSION_INTAKE_TRANSITIONS: Record<
  AdmissionIntakeStatus,
  AdmissionIntakeStatus[]
> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["CLOSED"],
  CLOSED: ["ARCHIVED"],
  ARCHIVED: [],
};

export const ADMISSION_PROGRAM_OFFERING_TRANSITIONS: Record<
  AdmissionProgramOfferingStatus,
  AdmissionProgramOfferingStatus[]
> = {
  DRAFT: ["OPEN", "ARCHIVED"],
  OPEN: ["PAUSED", "CLOSED"],
  PAUSED: ["OPEN", "CLOSED"],
  CLOSED: ["ARCHIVED"],
  ARCHIVED: [],
};

export function normalizeAdmissionsCode(value: string) {
  return value.trim().replace(/\s+/g, "-").toUpperCase();
}

export function admissionCycleAuditSnapshot(row: Pick<
  AdmissionCycle,
  "id" | "code" | "name" | "academic_year_label" | "starts_on" | "ends_on" | "status"
>) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    academic_year_label: row.academic_year_label,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    status: row.status,
  };
}

export function admissionIntakeAuditSnapshot(row: Pick<
  AdmissionIntake,
  "id" | "admission_cycle_id" | "code" | "name" | "starts_on" | "ends_on" | "status"
>) {
  return {
    id: row.id,
    admission_cycle_id: row.admission_cycle_id,
    code: row.code,
    name: row.name,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    status: row.status,
  };
}

export function admissionProgramOfferingAuditSnapshot(
  row: Pick<
    AdmissionProgramOffering,
    | "id"
    | "admission_intake_id"
    | "programme_id"
    | "application_opens_at"
    | "application_closes_at"
    | "seat_capacity"
    | "waitlist_capacity"
    | "status"
  >,
) {
  return {
    id: row.id,
    admission_intake_id: row.admission_intake_id,
    programme_id: row.programme_id,
    application_opens_at: row.application_opens_at,
    application_closes_at: row.application_closes_at,
    seat_capacity: row.seat_capacity,
    waitlist_capacity: row.waitlist_capacity,
    status: row.status,
  };
}

export const ADMISSION_APPLICANT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type AdmissionApplicantStatus = (typeof ADMISSION_APPLICANT_STATUSES)[number];

export const ADMISSION_APPLICANT_STATUS_LABELS: Record<AdmissionApplicantStatus, string> = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const ADMISSION_APPLICATION_STATUSES = ["DRAFT", "SUBMITTED", "CANCELLED"] as const;
export type AdmissionApplicationStatus = (typeof ADMISSION_APPLICATION_STATUSES)[number];

export const ADMISSION_APPLICATION_STATUS_LABELS: Record<AdmissionApplicationStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  CANCELLED: "Cancelled",
};

export const ADMISSION_APPLICATION_TRANSITIONS: Record<
  AdmissionApplicationStatus,
  AdmissionApplicationStatus[]
> = {
  DRAFT: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["CANCELLED"],
  CANCELLED: [],
};

export const ADMISSIONS_APPLICATIONS_WRITER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
  "APPLICATION_REVIEWER",
] as const;
export type AdmissionsApplicationsWriterRole =
  (typeof ADMISSIONS_APPLICATIONS_WRITER_ROLES)[number];

export function isAdmissionsApplicationsWriterRole(
  value: string | null | undefined,
): value is AdmissionsApplicationsWriterRole {
  return (
    !!value &&
    (ADMISSIONS_APPLICATIONS_WRITER_ROLES as readonly string[]).includes(value)
  );
}

export type AdmissionApplicant = {
  id: string;
  institution_id: string;
  user_id: string | null;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  email: string;
  mobile: string;
  alternate_mobile: string | null;
  date_of_birth: string | null;
  status: AdmissionApplicantStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionApplicationChannel =
  | "WEBSITE"
  | "PUBLIC_FORM"
  | "STAFF_ASSISTED"
  | "BULK_IMPORT"
  | "STUDENT_PORTAL";

export type AdmissionApplication = {
  id: string;
  institution_id: string;
  applicant_id: string;
  admission_program_offering_id: string;
  awarding_university_id: string | null;
  /** Operational campus stamp for academics handover; optional at intake. */
  campus_id?: string | null;
  /** Current portfolio owner. Null = unassigned (admin-only). */
  assigned_to_user_id?: string | null;
  application_number: string;
  status: AdmissionApplicationStatus;
  application_channel?: AdmissionApplicationChannel | null;
  started_at?: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  awarding_university_name?: string | null;
  awarding_university_code?: string | null;
};

export const ADMISSION_APPLICATION_CHANNEL_LABELS: Record<
  AdmissionApplicationChannel,
  string
> = {
  WEBSITE: "Website",
  PUBLIC_FORM: "Public form",
  STAFF_ASSISTED: "Staff assisted",
  BULK_IMPORT: "Bulk import",
  STUDENT_PORTAL: "Student portal",
};

export type AdmissionApplicationListItem = AdmissionApplication & {
  applicant_first_name: string;
  applicant_middle_name: string | null;
  applicant_last_name: string;
  applicant_email: string;
  applicant_mobile: string;
  programme_code: string;
  programme_name: string;
  intake_code: string;
  intake_name: string;
  cycle_code: string;
  cycle_name: string;
  /** College-facing business round label from shared helper. */
  business_round_label?: string | null;
  business_round_id?: string | null;
  business_next_action?: string | null;
  business_round_status?: string | null;
};

export type AdmissionApplicationFeePaymentSummary = {
  status: "PAID";
  gateway: string | null;
  gateway_status_code: string | null;
  amount_paid: string | null;
  currency: string;
  payment_reference: string | null;
  bank_ref_no: string | null;
  application_ref: string | null;
  paid_at: string | null;
};

export type AdmissionApplicationDetail = AdmissionApplicationListItem & {
  applicant_date_of_birth: string | null;
  applicant_alternate_mobile: string | null;
  applicant_status: AdmissionApplicantStatus;
  offering_status: string;
  intake_id: string;
  cycle_id: string;
  programme_id: string;
  application_fee_payment?: AdmissionApplicationFeePaymentSummary | null;
};

export type AdmissionApplicantListItem = AdmissionApplicant & {
  application_count?: number;
};

export type AdmissionApplicationsListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: AdmissionApplicationStatus | "ALL";
  cycleId: string;
  intakeId: string;
  programmeId: string;
  offeringId: string;
  businessRound: string;
  /** Reached-stage funnel filter (distinct from current businessRound). */
  reachedRound: string;
  roundStatus: string;
};

/** First-letter caps per word (e.g. "nikhilesh b" → "Nikhilesh B"). */
export function admissionPersonNameTitleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      word
        .split(/([-'])/)
        .map((segment) => {
          if (segment === "-" || segment === "'") return segment;
          if (!segment) return segment;
          return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
        })
        .join(""),
    )
    .join(" ");
}

export function admissionApplicantDisplayName(row: {
  first_name: string;
  middle_name?: string | null;
  last_name: string;
}) {
  // Lead import may store "-" when the college supplied a single-token Name.
  const last = row.last_name?.trim();
  const lastPart = last && last !== "-" ? last : null;
  return [row.first_name, row.middle_name, lastPart]
    .map((part) => part?.trim())
    .filter(Boolean)
    .map((part) => admissionPersonNameTitleCase(part as string))
    .join(" ");
}

export function admissionApplicantAuditSnapshot(
  row: Pick<
    AdmissionApplicant,
    | "id"
    | "first_name"
    | "middle_name"
    | "last_name"
    | "email"
    | "mobile"
    | "alternate_mobile"
    | "date_of_birth"
    | "status"
  >,
) {
  return {
    id: row.id,
    first_name: row.first_name,
    middle_name: row.middle_name,
    last_name: row.last_name,
    email: row.email,
    mobile: row.mobile,
    alternate_mobile: row.alternate_mobile,
    date_of_birth: row.date_of_birth,
    status: row.status,
  };
}

export function admissionApplicationAuditSnapshot(
  row: Pick<
    AdmissionApplication,
    | "id"
    | "applicant_id"
    | "admission_program_offering_id"
    | "application_number"
    | "status"
    | "submitted_at"
  >,
) {
  return {
    id: row.id,
    applicant_id: row.applicant_id,
    admission_program_offering_id: row.admission_program_offering_id,
    application_number: row.application_number,
    status: row.status,
    submitted_at: row.submitted_at,
  };
}

export const ADMISSION_LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "QUALIFIED",
  "NOT_INTERESTED",
  "CONVERTED",
  "CLOSED",
] as const;
export type AdmissionLeadStatus = (typeof ADMISSION_LEAD_STATUSES)[number];

export const ADMISSION_LEAD_STATUS_LABELS: Record<AdmissionLeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  FOLLOW_UP: "Follow-up",
  QUALIFIED: "Qualified",
  NOT_INTERESTED: "Not interested",
  CONVERTED: "Converted",
  CLOSED: "Closed",
};

/**
 * Manually assignable lead statuses derived from the canonical status list.
 * CONVERTED is excluded because conversion is exclusively handled by the
 * Convert to Application workflow (convert_admission_lead RPC + DB triggers).
 */
export const ADMISSION_LEAD_MANUAL_STATUSES: readonly AdmissionLeadStatus[] =
  ADMISSION_LEAD_STATUSES.filter((status) => status !== "CONVERTED");

function transitionsForManualLeadStatus(current: AdmissionLeadStatus): AdmissionLeadStatus[] {
  return ADMISSION_LEAD_MANUAL_STATUSES.filter((status) => status !== current);
}

/**
 * Normal status changes via changeLeadStatus / UI.
 * Every non-converted status can transition to any other non-converted status.
 * CONVERTED is never applied or exited through this graph — use convert_admission_lead.
 */
export const ADMISSION_LEAD_TRANSITIONS: Record<AdmissionLeadStatus, AdmissionLeadStatus[]> = {
  NEW: transitionsForManualLeadStatus("NEW"),
  CONTACTED: transitionsForManualLeadStatus("CONTACTED"),
  FOLLOW_UP: transitionsForManualLeadStatus("FOLLOW_UP"),
  QUALIFIED: transitionsForManualLeadStatus("QUALIFIED"),
  NOT_INTERESTED: transitionsForManualLeadStatus("NOT_INTERESTED"),
  CONVERTED: [],
  CLOSED: transitionsForManualLeadStatus("CLOSED"),
};

/**
 * Canonical convert-from statuses — matches SQL convert_admission_lead.
 * Conversion is a separate RPC path (not changeLeadStatus).
 */
export const ADMISSION_LEAD_CONVERTIBLE_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "QUALIFIED",
] as const;
export type AdmissionLeadConvertibleStatus =
  (typeof ADMISSION_LEAD_CONVERTIBLE_STATUSES)[number];

export function isAdmissionLeadConvertibleStatus(
  value: string | null | undefined,
): value is AdmissionLeadConvertibleStatus {
  return (
    typeof value === "string" &&
    (ADMISSION_LEAD_CONVERTIBLE_STATUSES as readonly string[]).includes(value)
  );
}

/** Manual createLead outcome contract for UI. */
export const CREATE_ADMISSION_LEAD_OUTCOMES = [
  "CREATED",
  "EXISTING_LEAD",
  "AMBIGUOUS_DUPLICATE",
] as const;
export type CreateAdmissionLeadOutcome = (typeof CREATE_ADMISSION_LEAD_OUTCOMES)[number];

export const ADMISSION_LEAD_SOURCES = [
  "WEBSITE",
  "WALK_IN",
  "PHONE",
  "WHATSAPP",
  "EMAIL",
  "COLLEGE_EVENT",
  "REFERRAL",
  "SOCIAL_MEDIA",
  "CAMPAIGN",
  "META_LEAD_ADS",
  "GOOGLE_ADS",
  "GOOGLE_SHEETS",
  "MANUAL_IMPORT",
  "OTHER",
] as const;
export type AdmissionLeadSource = (typeof ADMISSION_LEAD_SOURCES)[number];

export const ADMISSION_LEAD_SOURCE_LABELS: Record<AdmissionLeadSource, string> = {
  WEBSITE: "Website",
  WALK_IN: "Walk-in",
  PHONE: "Phone",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  COLLEGE_EVENT: "College event",
  REFERRAL: "Referral",
  SOCIAL_MEDIA: "Social media",
  CAMPAIGN: "Campaign",
  META_LEAD_ADS: "Meta Lead Ads",
  GOOGLE_ADS: "Google Ads",
  GOOGLE_SHEETS: "Google Sheets",
  MANUAL_IMPORT: "Manual Import",
  OTHER: "Other",
};

/** Display label for a catalogue source code (seeded or institution-defined). */
export function admissionLeadSourceLabel(source: string | null | undefined): string {
  if (!source) return "—";
  const known = ADMISSION_LEAD_SOURCE_LABELS[source as AdmissionLeadSource];
  if (known) return known;
  return source
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export const ADMISSION_LEAD_FOLLOWUP_TYPES = [
  "CALL",
  "WHATSAPP",
  "EMAIL",
  "IN_PERSON",
  "OTHER",
] as const;
export type AdmissionLeadFollowupType = (typeof ADMISSION_LEAD_FOLLOWUP_TYPES)[number];

export const ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS: Record<AdmissionLeadFollowupType, string> = {
  CALL: "Call",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  IN_PERSON: "In person",
  OTHER: "Other",
};

export const ADMISSIONS_LEADS_WRITER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
] as const;
export type AdmissionsLeadsWriterRole = (typeof ADMISSIONS_LEADS_WRITER_ROLES)[number];

export function isAdmissionsLeadsWriterRole(
  value: string | null | undefined,
): value is AdmissionsLeadsWriterRole {
  return !!value && (ADMISSIONS_LEADS_WRITER_ROLES as readonly string[]).includes(value);
}

export const ADMISSION_LEAD_FOLLOWUP_DUE_FILTERS = [
  "ALL",
  "OVERDUE",
  "TODAY",
  "UPCOMING",
] as const;
export type AdmissionLeadFollowupDueFilter =
  (typeof ADMISSION_LEAD_FOLLOWUP_DUE_FILTERS)[number];

export type AdmissionLead = {
  id: string;
  institution_id: string;
  lead_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  email: string | null;
  mobile: string;
  alternate_mobile: string | null;
  programme_id: string | null;
  admission_program_offering_id: string | null;
  /** Prior / feeder college name (staff create; optional). */
  college_name?: string | null;
  /** Prior college degree / qualification (staff create; optional). */
  college_degree?: string | null;
  /** Acquisition source catalogue code (legacy enum codes + institution vendors). */
  source: string;
  /** FK to admission_lead_sources when master/attribution migration is applied. */
  primary_source_id?: string | null;
  /** Authorised conversion/closing source — independent of primary acquisition. */
  closing_source_id?: string | null;
  closing_source_set_by?: string | null;
  closing_source_set_at?: string | null;
  closing_source_note?: string | null;
  status: AdmissionLeadStatus;
  assigned_to_user_id: string | null;
  enquiry_summary: string | null;
  next_follow_up_at: string | null;
  converted_applicant_id: string | null;
  converted_application_id: string | null;
  converted_at: string | null;
  /** Integration provider key when created via intake (non-secret). */
  external_provider?: string | null;
  /** Provider-side lead id for idempotency (non-secret). */
  external_lead_id?: string | null;
  /** Form / campaign reference when provided by the source. */
  external_form_or_campaign?: string | null;
  /** When the intake request was received. */
  intake_received_at?: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  /** Soft-delete timestamp when removed from Command Desk (retained for Super Admin). */
  deleted_at?: string | null;
  deleted_by?: string | null;
  /** Optional staff reason when archiving (soft-deleting) from Command Desk. */
  deletion_reason?: string | null;
};

/** Retention row for Super Admin after CRM soft-delete. */
export type AdmissionDeletedLead = {
  id: string;
  institution_id: string;
  lead_id: string;
  lead_number: string;
  display_name: string;
  mobile: string | null;
  email: string | null;
  source: string | null;
  status_before: string;
  assigned_to_user_id: string | null;
  assigned_to_name: string | null;
  programme_id: string | null;
  admission_program_offering_id: string | null;
  snapshot: Record<string, unknown>;
  deleted_by: string | null;
  deleted_by_name: string | null;
  deleted_at: string;
  deletion_reason?: string | null;
  deleted_by_role?: string | null;
  bulk_operation_id?: string | null;
  created_by_user_id?: string | null;
  created_by_name?: string | null;
  vendor_label?: string | null;
  scope_id?: string | null;
  latest_deletion_event_id?: string | null;
};

/** Immutable row from admission_lead_deletion_events (monitoring / audit trail). */
export type AdmissionLeadDeletionEvent = {
  id: string;
  institution_id: string;
  lead_id: string;
  lead_number: string;
  display_name: string;
  mobile: string | null;
  email: string | null;
  source: string | null;
  vendor_label: string | null;
  status_before: string;
  assigned_to_user_id: string | null;
  assigned_to_name: string | null;
  created_by_user_id: string | null;
  created_by_name: string | null;
  scope_id: string | null;
  deleted_by: string;
  deleted_by_name: string | null;
  deleted_by_role: string | null;
  deleted_at: string;
  deletion_reason: string | null;
  bulk_operation_id: string | null;
  recovery_status: "DELETED" | "RESTORED";
  restored_at: string | null;
  restored_by: string | null;
  restored_by_name: string | null;
  created_at: string;
};

export type CreateAdmissionLeadResult = {
  outcome: CreateAdmissionLeadOutcome;
  lead: AdmissionLead | null;
  existingLeadId: string | null;
  emailMatchLeadId: string | null;
  reason: string | null;
};

export type AdmissionLeadListItem = AdmissionLead & {
  programme_code: string | null;
  programme_name: string | null;
  offering_label: string | null;
  assigned_to_name: string | null;
  assigned_to_email: string | null;
  /** Status of linked application when converted_application_id is set (Lead Desk). */
  linked_application_status?: "DRAFT" | "SUBMITTED" | "CANCELLED" | null;
  /** Staff full name from created_by FK (manual create / backfilled import uploader). */
  created_by_name?: string | null;
  /** Import batch uploader name when created_by is null but batch evidence exists. */
  uploaded_by_name?: string | null;
  /** Primary catalogue source display name when primary_source_id is set. */
  primary_source_name?: string | null;
  primary_source_category?: string | null;
  /** Primary attribution import batch when available (list enrichment / export). */
  import_batch_id?: string | null;
  /** Display: Added / Uploaded By (staff name or integration/vendor label). */
  added_by_label?: string | null;
  /** Compact Source / Vendor tag for list + export. */
  source_vendor_label?: string | null;
  /** Derived creation channel label (Manual Entry, Excel Import, Collegedunia, …). */
  creation_method_label?: string | null;
  creation_method_code?: string | null;
  /** Latest logged call outcome for Lead Desk Journey column. */
  last_call_outcome?: AdmissionLeadCallOutcome | null;
  /** Database-backed latest call activity summary for Lead Desk Actions column. */
  call_summary?: import("@/lib/admissions/lead-communication-status").LeadCallSummary | null;
  /** Database-backed latest WhatsApp activity summary for Lead Desk Actions column. */
  whatsapp_summary?: import("@/lib/admissions/lead-communication-status").LeadWhatsAppSummary | null;
};

export type AdmissionLeadFollowup = {
  id: string;
  institution_id: string;
  lead_id: string;
  follow_up_type: AdmissionLeadFollowupType;
  summary: string;
  outcome: string | null;
  occurred_at: string;
  next_follow_up_at: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name?: string | null;
};

export type AdmissionLeadsListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: AdmissionLeadStatus | "ALL";
  source: string;
  assignedToUserId: string;
  programmeId: string;
  followUpDue: AdmissionLeadFollowupDueFilter;
  mine: boolean;
  queue:
    | "ALL"
    | "MY"
    | "NEEDS_FOLLOW_UP"
    | "OVERDUE"
    | "QUALIFIED"
    | "CONVERTED"
    | "UNASSIGNED";
};

export function admissionLeadDisplayName(row: {
  first_name: string;
  middle_name?: string | null;
  last_name: string;
}) {
  return admissionApplicantDisplayName(row);
}

export function admissionLeadAuditSnapshot(
  row: Pick<
    AdmissionLead,
    | "id"
    | "lead_number"
    | "status"
    | "source"
    | "assigned_to_user_id"
    | "programme_id"
    | "admission_program_offering_id"
    | "next_follow_up_at"
    | "converted_applicant_id"
    | "converted_application_id"
  >,
) {
  return {
    id: row.id,
    lead_number: row.lead_number,
    status: row.status,
    source: row.source,
    assigned_to_user_id: row.assigned_to_user_id,
    programme_id: row.programme_id,
    admission_program_offering_id: row.admission_program_offering_id,
    next_follow_up_at: row.next_follow_up_at,
    converted_applicant_id: row.converted_applicant_id,
    converted_application_id: row.converted_application_id,
  };
}

export const ADMISSION_DOCUMENT_CATEGORIES = [
  "IDENTITY",
  "ACADEMIC",
  "ADDRESS",
  "TRANSFER",
  "CATEGORY",
  "EMPLOYMENT",
  "PHOTO",
  "OTHER",
] as const;
export type AdmissionDocumentCategory = (typeof ADMISSION_DOCUMENT_CATEGORIES)[number];

export const ADMISSION_DOCUMENT_CATEGORY_LABELS: Record<AdmissionDocumentCategory, string> = {
  IDENTITY: "Identity",
  ACADEMIC: "Academic",
  ADDRESS: "Address",
  TRANSFER: "Transfer",
  CATEGORY: "Category",
  EMPLOYMENT: "Employment",
  PHOTO: "Photo",
  OTHER: "Other",
};

export const ADMISSION_DOCUMENT_TYPE_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionDocumentTypeStatus = (typeof ADMISSION_DOCUMENT_TYPE_STATUSES)[number];

export const ADMISSION_DOCUMENT_REQUIREMENT_LEVELS = ["REQUIRED", "OPTIONAL"] as const;
export type AdmissionDocumentRequirementLevel =
  (typeof ADMISSION_DOCUMENT_REQUIREMENT_LEVELS)[number];

export const ADMISSION_DOCUMENT_REQUIREMENT_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionDocumentRequirementStatus =
  (typeof ADMISSION_DOCUMENT_REQUIREMENT_STATUSES)[number];

export const ADMISSION_APPLICATION_DOCUMENT_STATUSES = [
  "UPLOADED",
  "UNDER_REVIEW",
  "VERIFIED",
  "REJECTED",
] as const;
export type AdmissionApplicationDocumentStatus =
  (typeof ADMISSION_APPLICATION_DOCUMENT_STATUSES)[number];

export const ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS: Record<
  AdmissionApplicationDocumentStatus,
  string
> = {
  UPLOADED: "Uploaded",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  REJECTED: "Rejected — resubmission required",
};

export const ADMISSION_APPLICATION_DOCUMENT_TRANSITIONS: Record<
  AdmissionApplicationDocumentStatus,
  AdmissionApplicationDocumentStatus[]
> = {
  UPLOADED: ["UNDER_REVIEW", "VERIFIED", "REJECTED"],
  UNDER_REVIEW: ["VERIFIED", "REJECTED"],
  VERIFIED: [],
  REJECTED: [],
};

export const ADMISSIONS_DOCUMENTS_VERIFIER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "APPLICATION_REVIEWER",
] as const;
export type AdmissionsDocumentsVerifierRole =
  (typeof ADMISSIONS_DOCUMENTS_VERIFIER_ROLES)[number];

export function isAdmissionsDocumentsVerifierRole(
  value: string | null | undefined,
): value is AdmissionsDocumentsVerifierRole {
  return (
    !!value && (ADMISSIONS_DOCUMENTS_VERIFIER_ROLES as readonly string[]).includes(value)
  );
}

export const ADMISSION_DOCUMENTS_BUCKET = "admission-documents";
export const ADMISSION_DEFAULT_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;
export const ADMISSION_DEFAULT_MAX_FILE_SIZE_MB = 5;

export type AdmissionDocumentType = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  description: string | null;
  category: AdmissionDocumentCategory;
  allowed_mime_types: string[];
  max_file_size_mb: number;
  status: AdmissionDocumentTypeStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionDocumentRequirement = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  document_type_id: string;
  requirement_level: AdmissionDocumentRequirementLevel;
  display_order: number;
  instructions: string | null;
  status: AdmissionDocumentRequirementStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionDocumentRequirementListItem = AdmissionDocumentRequirement & {
  document_type_code: string;
  document_type_name: string;
  document_type_category: AdmissionDocumentCategory;
  document_type_status: AdmissionDocumentTypeStatus;
  allowed_mime_types: string[];
  max_file_size_mb: number;
};

export type AdmissionApplicationDocument = {
  id: string;
  institution_id: string;
  application_id: string;
  document_type_id: string;
  document_requirement_id: string | null;
  storage_bucket: string;
  storage_path: string;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_status: AdmissionApplicationDocumentStatus;
  version: number;
  is_current: boolean;
  rejection_reason: string | null;
  submitted_at: string;
  submitted_by: string | null;
  verified_at: string | null;
  verified_by: string | null;
  /** Phase 4: set while quarantined (hidden from Admissions views). */
  quarantined_at?: string | null;
  quarantine_recovery_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type AdmissionDocumentVerificationEvent = {
  id: string;
  institution_id: string;
  application_document_id: string;
  from_status: AdmissionApplicationDocumentStatus | null;
  to_status: AdmissionApplicationDocumentStatus;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
  performed_by_name?: string | null;
};

export type AdmissionDocumentChecklistItem = {
  document_type_id: string;
  document_type_code: string;
  document_type_name: string;
  document_type_category: AdmissionDocumentCategory;
  requirement_id: string | null;
  requirement_level: AdmissionDocumentRequirementLevel | "AD_HOC";
  display_order: number;
  instructions: string | null;
  checklist_status:
    | "MISSING"
    | "UPLOADED"
    | "UNDER_REVIEW"
    | "VERIFIED"
    | "REJECTED"
    | "OPTIONAL_MISSING";
  current_document: AdmissionApplicationDocument | null;
  versions: AdmissionApplicationDocument[];
  allowed_mime_types: string[];
  max_file_size_mb: number;
};

export type AdmissionDocumentCompleteness = {
  requiredTotal: number;
  requiredVerified: number;
  requiredMissing: number;
  requiredRejected: number;
  requiredUnderReview: number;
  state: "INCOMPLETE" | "UNDER_REVIEW" | "ACTION_REQUIRED" | "COMPLETE";
  summary: string;
};

export function computeAdmissionDocumentCompleteness(
  items: AdmissionDocumentChecklistItem[],
): AdmissionDocumentCompleteness {
  const required = items.filter((item) => item.requirement_level === "REQUIRED");
  const requiredVerified = required.filter((item) => item.checklist_status === "VERIFIED").length;
  const requiredMissing = required.filter((item) => item.checklist_status === "MISSING").length;
  const requiredRejected = required.filter((item) => item.checklist_status === "REJECTED").length;
  const requiredUnderReview = required.filter((item) =>
    item.checklist_status === "UNDER_REVIEW" || item.checklist_status === "UPLOADED",
  ).length;
  let state: AdmissionDocumentCompleteness["state"] = "INCOMPLETE";
  if (requiredRejected > 0) state = "ACTION_REQUIRED";
  else if (requiredMissing > 0) state = "INCOMPLETE";
  else if (requiredUnderReview > 0) state = "UNDER_REVIEW";
  else state = "COMPLETE";
  return {
    requiredTotal: required.length,
    requiredVerified,
    requiredMissing,
    requiredRejected,
    requiredUnderReview,
    state,
    summary:
      required.length === 0
        ? "No documents required"
        : `${requiredVerified} / ${required.length} required verified`,
  };
}

export const ADMISSION_ELIGIBILITY_RULE_CATEGORIES = [
  "ACADEMIC",
  "DOCUMENT",
  "AGE",
  "EXPERIENCE",
  "CUSTOM",
] as const;
export type AdmissionEligibilityRuleCategory =
  (typeof ADMISSION_ELIGIBILITY_RULE_CATEGORIES)[number];

export const ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS: Record<
  AdmissionEligibilityRuleCategory,
  string
> = {
  ACADEMIC: "Academic",
  DOCUMENT: "Document",
  AGE: "Age",
  EXPERIENCE: "Experience",
  CUSTOM: "Custom",
};

export const ADMISSION_ELIGIBILITY_RULE_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionEligibilityRuleStatus =
  (typeof ADMISSION_ELIGIBILITY_RULE_STATUSES)[number];

export const ADMISSION_ELIGIBILITY_REVIEW_STATUSES = [
  "PENDING",
  "IN_REVIEW",
  "ELIGIBLE",
  "CONDITIONALLY_ELIGIBLE",
  "NOT_ELIGIBLE",
  "PENDING_INFORMATION",
] as const;
export type AdmissionEligibilityReviewStatus =
  (typeof ADMISSION_ELIGIBILITY_REVIEW_STATUSES)[number];

export const ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS: Record<
  AdmissionEligibilityReviewStatus,
  string
> = {
  PENDING: "Pending",
  IN_REVIEW: "In review",
  ELIGIBLE: "Eligible",
  CONDITIONALLY_ELIGIBLE: "Conditionally eligible",
  NOT_ELIGIBLE: "Not eligible",
  PENDING_INFORMATION: "Pending information",
};

export const ADMISSION_ELIGIBILITY_REVIEW_TRANSITIONS: Record<
  AdmissionEligibilityReviewStatus,
  AdmissionEligibilityReviewStatus[]
> = {
  PENDING: ["IN_REVIEW"],
  IN_REVIEW: ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE", "NOT_ELIGIBLE", "PENDING_INFORMATION"],
  ELIGIBLE: ["IN_REVIEW"],
  CONDITIONALLY_ELIGIBLE: ["IN_REVIEW"],
  NOT_ELIGIBLE: ["IN_REVIEW"],
  PENDING_INFORMATION: ["IN_REVIEW"],
};

export const ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES = [
  "PENDING",
  "SATISFIED",
  "NOT_SATISFIED",
  "WAIVED",
  "NOT_APPLICABLE",
] as const;
export type AdmissionEligibilityRuleResultStatus =
  (typeof ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES)[number];

export const ADMISSION_ELIGIBILITY_RULE_RESULT_STATUS_LABELS: Record<
  AdmissionEligibilityRuleResultStatus,
  string
> = {
  PENDING: "Pending",
  SATISFIED: "Satisfied",
  NOT_SATISFIED: "Not satisfied",
  WAIVED: "Waived",
  NOT_APPLICABLE: "Not applicable",
};

export const ADMISSIONS_ELIGIBILITY_REVIEWER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "APPLICATION_REVIEWER",
] as const;
export type AdmissionsEligibilityReviewerRole =
  (typeof ADMISSIONS_ELIGIBILITY_REVIEWER_ROLES)[number];

export function isAdmissionsEligibilityReviewerRole(
  value: string | null | undefined,
): value is AdmissionsEligibilityReviewerRole {
  return (
    !!value && (ADMISSIONS_ELIGIBILITY_REVIEWER_ROLES as readonly string[]).includes(value)
  );
}

export type AdmissionEligibilityCriteria = {
  minimum_percentage?: number | null;
  required_qualification?: string | null;
  minimum_age?: number | null;
  maximum_age?: number | null;
  minimum_work_experience_years?: number | null;
  requires_verified_documents?: boolean | null;
  manual_review_required?: boolean | null;
  notes?: string | null;
};

export type AdmissionEligibilityRule = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  code: string;
  name: string;
  description: string | null;
  category: AdmissionEligibilityRuleCategory;
  criteria: AdmissionEligibilityCriteria;
  is_mandatory: boolean;
  display_order: number;
  status: AdmissionEligibilityRuleStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionEligibilityReview = {
  id: string;
  institution_id: string;
  application_id: string;
  status: AdmissionEligibilityReviewStatus;
  decision_reason: string | null;
  conditions: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionEligibilityRuleResult = {
  id: string;
  institution_id: string;
  eligibility_review_id: string;
  eligibility_rule_id: string;
  result_status: AdmissionEligibilityRuleResultStatus;
  remarks: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  rule_code?: string;
  rule_name?: string;
  rule_category?: AdmissionEligibilityRuleCategory;
  is_mandatory?: boolean;
};

export type AdmissionEligibilityEvent = {
  id: string;
  institution_id: string;
  eligibility_review_id: string;
  from_status: AdmissionEligibilityReviewStatus | null;
  to_status: AdmissionEligibilityReviewStatus;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export type AdmissionEligibilityReviewDetail = {
  review: AdmissionEligibilityReview | null;
  rules: AdmissionEligibilityRule[];
  results: AdmissionEligibilityRuleResult[];
  events: AdmissionEligibilityEvent[];
  documentCompleteness: AdmissionDocumentCompleteness;
};

export const ADMISSION_ASSESSMENT_TYPES = [
  "MET",
  "APTITUDE",
  "WRITTEN_TEST",
  "CUSTOM",
] as const;
export type AdmissionAssessmentType = (typeof ADMISSION_ASSESSMENT_TYPES)[number];

export const ADMISSION_ASSESSMENT_TYPE_LABELS: Record<AdmissionAssessmentType, string> = {
  MET: "MET",
  APTITUDE: "Aptitude",
  WRITTEN_TEST: "Written test",
  CUSTOM: "Custom",
};

export const ADMISSION_ASSESSMENT_DEFINITION_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionAssessmentDefinitionStatus =
  (typeof ADMISSION_ASSESSMENT_DEFINITION_STATUSES)[number];

export const ADMISSION_PROGRAM_ASSESSMENT_LEVELS = ["REQUIRED", "OPTIONAL"] as const;
export type AdmissionProgramAssessmentLevel =
  (typeof ADMISSION_PROGRAM_ASSESSMENT_LEVELS)[number];

export const ADMISSION_PROGRAM_ASSESSMENT_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionProgramAssessmentStatus =
  (typeof ADMISSION_PROGRAM_ASSESSMENT_STATUSES)[number];

export const ADMISSION_ASSESSMENT_ATTEMPT_STATUSES = [
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;
export type AdmissionAssessmentAttemptStatus =
  (typeof ADMISSION_ASSESSMENT_ATTEMPT_STATUSES)[number];

export const ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS: Record<
  AdmissionAssessmentAttemptStatus,
  string
> = {
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

export const ADMISSION_ASSESSMENT_RESULTS = ["PENDING", "PASS", "FAIL"] as const;
export type AdmissionAssessmentResult = (typeof ADMISSION_ASSESSMENT_RESULTS)[number];

export const ADMISSION_ASSESSMENT_RESULT_LABELS: Record<AdmissionAssessmentResult, string> = {
  PENDING: "Pending",
  PASS: "Pass",
  FAIL: "Fail",
};

export const ADMISSION_ASSESSMENT_MODES = ["OFFLINE", "ONLINE"] as const;
export type AdmissionAssessmentMode = (typeof ADMISSION_ASSESSMENT_MODES)[number];

export type AdmissionAssessmentDefinition = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  description: string | null;
  assessment_type: AdmissionAssessmentType;
  maximum_marks: number;
  pass_marks: number;
  duration_minutes: number | null;
  status: AdmissionAssessmentDefinitionStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionProgramAssessment = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  assessment_definition_id: string;
  requirement_level: AdmissionProgramAssessmentLevel;
  maximum_attempts: number;
  pass_marks_override: number | null;
  instructions: string | null;
  status: AdmissionProgramAssessmentStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  assessment_code?: string;
  assessment_name?: string;
  assessment_type?: AdmissionAssessmentType;
  maximum_marks?: number;
  pass_marks?: number;
  duration_minutes?: number | null;
};

export type AdmissionAssessmentAttempt = {
  id: string;
  institution_id: string;
  application_id: string;
  program_assessment_id: string;
  assessment_definition_id: string;
  attempt_number: number;
  scheduled_at: string | null;
  mode: AdmissionAssessmentMode;
  venue_or_link: string | null;
  attempt_status: AdmissionAssessmentAttemptStatus;
  maximum_marks: number;
  pass_marks: number;
  score: number | null;
  result: AdmissionAssessmentResult;
  evaluated_by: string | null;
  evaluated_at: string | null;
  remarks: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  assessment_code?: string;
  assessment_name?: string;
};

export type AdmissionApplicationAssessmentPanel = {
  mappings: AdmissionProgramAssessment[];
  attempts: AdmissionAssessmentAttempt[];
  eligibilityStatus: AdmissionEligibilityReviewStatus | null;
  canSchedule: boolean;
};

export function deriveAdmissionAssessmentResult(
  score: number,
  passMarks: number,
): Exclude<AdmissionAssessmentResult, "PENDING"> {
  return score >= passMarks ? "PASS" : "FAIL";
}

export function isEligibilityGateOpenForAssessment(
  status: AdmissionEligibilityReviewStatus | null | undefined,
) {
  return status === "ELIGIBLE" || status === "CONDITIONALLY_ELIGIBLE";
}

export const ADMISSION_INTERVIEW_TYPES = [
  "PERSONAL",
  "FACULTY",
  "TECHNICAL",
  "MANAGEMENT",
  "CUSTOM",
] as const;
export type AdmissionInterviewType = (typeof ADMISSION_INTERVIEW_TYPES)[number];

export const ADMISSION_INTERVIEW_TYPE_LABELS: Record<AdmissionInterviewType, string> = {
  PERSONAL: "Personal",
  FACULTY: "Faculty",
  TECHNICAL: "Technical",
  MANAGEMENT: "Management",
  CUSTOM: "Custom",
};

export const ADMISSION_INTERVIEW_STATUSES = [
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;
export type AdmissionInterviewStatus = (typeof ADMISSION_INTERVIEW_STATUSES)[number];

export const ADMISSION_INTERVIEW_STATUS_LABELS: Record<AdmissionInterviewStatus, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

export const ADMISSION_INTERVIEW_MODES = ["OFFLINE", "ONLINE"] as const;
export type AdmissionInterviewMode = (typeof ADMISSION_INTERVIEW_MODES)[number];

export const ADMISSION_INTERVIEW_EVALUATION_STATUSES = ["DRAFT", "SUBMITTED"] as const;
export type AdmissionInterviewEvaluationStatus =
  (typeof ADMISSION_INTERVIEW_EVALUATION_STATUSES)[number];

export const ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS = [
  "RECOMMEND",
  "HOLD",
  "NOT_RECOMMEND",
] as const;
export type AdmissionInterviewPanelRecommendation =
  (typeof ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS)[number];

export const ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS: Record<
  AdmissionInterviewPanelRecommendation,
  string
> = {
  RECOMMEND: "Recommend",
  HOLD: "Hold",
  NOT_RECOMMEND: "Not recommend",
};

export const ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS = [
  "RECOMMENDED",
  "HOLD",
  "NOT_RECOMMENDED",
] as const;
export type AdmissionInterviewFinalRecommendation =
  (typeof ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS)[number];

export const ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS: Record<
  AdmissionInterviewFinalRecommendation,
  string
> = {
  RECOMMENDED: "Recommended",
  HOLD: "Hold",
  NOT_RECOMMENDED: "Not recommended",
};

export const ADMISSIONS_INTERVIEW_MANAGER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "APPLICATION_REVIEWER",
] as const;

export function isAdmissionsInterviewManagerRole(
  value: string | null | undefined,
): value is (typeof ADMISSIONS_INTERVIEW_MANAGER_ROLES)[number] {
  return !!value && (ADMISSIONS_INTERVIEW_MANAGER_ROLES as readonly string[]).includes(value);
}

export function isAdmissionsPanelMemberRole(value: string | null | undefined) {
  return value === "PANEL_MEMBER";
}

export type AdmissionInterviewRound = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  code: string;
  name: string;
  description: string | null;
  round_order: number;
  interview_type: AdmissionInterviewType;
  is_required: boolean;
  duration_minutes: number;
  minimum_panel_size: number;
  maximum_attempts: number;
  minimum_recommended_score: number | null;
  instructions: string | null;
  status: "ACTIVE" | "INACTIVE";
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  criteria_total?: number;
};

export type AdmissionInterviewCriterion = {
  id: string;
  institution_id: string;
  interview_round_id: string;
  code: string;
  name: string;
  description: string | null;
  maximum_score: number;
  display_order: number;
  is_required: boolean;
  status: "ACTIVE" | "INACTIVE";
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionInterview = {
  id: string;
  institution_id: string;
  application_id: string;
  interview_round_id: string;
  attempt_number: number;
  scheduled_at: string;
  duration_minutes: number;
  mode: AdmissionInterviewMode;
  venue: string | null;
  meeting_link: string | null;
  status: AdmissionInterviewStatus;
  started_at: string | null;
  completed_at: string | null;
  final_score: number | null;
  final_recommendation: AdmissionInterviewFinalRecommendation | null;
  remarks: string | null;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  round_name?: string;
  round_code?: string;
  interview_type?: AdmissionInterviewType;
  application_number?: string;
  applicant_name?: string;
  /** Active panel member display names for list cards. */
  interviewer_names?: string[];
};

export type AdmissionInterviewPanelAssignment = {
  id: string;
  institution_id: string;
  interview_id: string;
  user_id: string;
  staff_membership_id: string;
  status: "ACTIVE" | "REMOVED";
  assigned_at: string;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
  user_name?: string | null;
  role_code?: string | null;
};

export type AdmissionInterviewEvaluationScore = {
  id: string;
  institution_id: string;
  evaluation_id: string;
  criterion_id: string;
  score: number;
  remarks: string | null;
  created_at: string;
  updated_at: string;
  criterion_name?: string;
  maximum_score?: number;
};

export type AdmissionInterviewEvaluation = {
  id: string;
  institution_id: string;
  interview_id: string;
  panel_assignment_id: string;
  evaluator_user_id: string;
  status: AdmissionInterviewEvaluationStatus;
  total_score: number | null;
  recommendation: AdmissionInterviewPanelRecommendation | null;
  remarks: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  evaluator_name?: string | null;
  scores?: AdmissionInterviewEvaluationScore[];
};

export type AdmissionInterviewEvent = {
  id: string;
  institution_id: string;
  interview_id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export type AdmissionApplicationInterviewPanel = {
  rounds: AdmissionInterviewRound[];
  interviews: AdmissionInterview[];
  eligibilityStatus: AdmissionEligibilityReviewStatus | null;
  assessmentReady: boolean;
  canSchedule: boolean;
};

export type AdmissionInterviewReadiness = {
  requiredRounds: number;
  completedRequiredRounds: number;
  allRequiredComplete: boolean;
  latestRecommendation: AdmissionInterviewFinalRecommendation | null;
  summary: string;
};

export function isEligibilityGateOpenForInterview(
  status: AdmissionEligibilityReviewStatus | null | undefined,
) {
  return status === "ELIGIBLE" || status === "CONDITIONALLY_ELIGIBLE";
}

export const ADMISSION_SELECTION_DECISIONS = [
  "PENDING",
  "SELECTED",
  "WAITLISTED",
  "REJECTED",
  "HOLD",
] as const;
export type AdmissionSelectionDecisionStatus =
  (typeof ADMISSION_SELECTION_DECISIONS)[number];

export const ADMISSION_SELECTION_DECISION_LABELS: Record<
  AdmissionSelectionDecisionStatus,
  string
> = {
  PENDING: "Pending",
  SELECTED: "Selected",
  WAITLISTED: "Waitlisted",
  REJECTED: "Rejected",
  HOLD: "Hold",
};

export const ADMISSION_OFFER_STATUSES = [
  "DRAFT",
  "ISSUED",
  "ACCEPTED",
  "DECLINED",
  "EXPIRED",
  "WITHDRAWN",
] as const;
export type AdmissionOfferStatus = (typeof ADMISSION_OFFER_STATUSES)[number];

export const ADMISSION_OFFER_STATUS_LABELS: Record<AdmissionOfferStatus, string> = {
  DRAFT: "Draft",
  ISSUED: "Issued",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
  WITHDRAWN: "Withdrawn",
};

export const ADMISSIONS_SELECTION_MANAGER_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
] as const;

export function isAdmissionsSelectionManagerRole(
  value: string | null | undefined,
): value is (typeof ADMISSIONS_SELECTION_MANAGER_ROLES)[number] {
  return !!value && (ADMISSIONS_SELECTION_MANAGER_ROLES as readonly string[]).includes(value);
}

export type AdmissionSelectionDecision = {
  id: string;
  institution_id: string;
  application_id: string;
  decision: AdmissionSelectionDecisionStatus;
  decision_reason: string | null;
  remarks: string | null;
  interview_recommendation_at_decision: AdmissionInterviewFinalRecommendation | null;
  override_interview: boolean;
  decided_by: string | null;
  decided_at: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionSelectionEvent = {
  id: string;
  institution_id: string;
  application_id: string;
  selection_decision_id: string;
  event_type: string;
  from_decision: string | null;
  to_decision: string | null;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export type AdmissionSelectionReadiness = {
  applicationReady: boolean;
  documentsReady: boolean;
  eligibilityReady: boolean;
  assessmentReady: boolean;
  interviewReady: boolean;
  ready: boolean;
  applicationStatus: string | null;
  documentsSummary: string;
  eligibilityStatus: AdmissionEligibilityReviewStatus | null;
  eligibilityCondition: string | null;
  assessmentSummary: string;
  interviewSummary: string;
  interviewRecommendation: AdmissionInterviewFinalRecommendation | null;
  blockers: string[];
};

export type AdmissionOffer = {
  id: string;
  institution_id: string;
  application_id: string;
  selection_decision_id: string;
  admission_program_offering_id: string;
  awarding_university_id: string | null;
  offer_number: string;
  version: number;
  status: AdmissionOfferStatus;
  issued_at: string | null;
  valid_until: string | null;
  accepted_at: string | null;
  declined_at: string | null;
  expired_at: string | null;
  withdrawn_at: string | null;
  issued_by: string | null;
  accepted_by: string | null;
  declined_by: string | null;
  withdrawn_by: string | null;
  conditions_text: string | null;
  instructions_text: string | null;
  decline_reason: string | null;
  withdrawal_reason: string | null;
  snapshot_applicant_name: string | null;
  snapshot_application_number: string | null;
  snapshot_programme_name: string | null;
  snapshot_intake_name: string | null;
  snapshot_cycle_name: string | null;
  snapshot_institution_name: string | null;
  snapshot_awarding_university_name: string | null;
  snapshot_awarding_university_code: string | null;
  letter_html: string | null;
  reissued_from_offer_id: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  applicant_name?: string | null;
  application_number?: string | null;
  programme_code?: string | null;
  programme_name?: string | null;
};

export type AdmissionOfferEvent = {
  id: string;
  institution_id: string;
  offer_id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export type AdmissionConfirmationReadiness = {
  selectionSelected: boolean;
  hasActiveOrAcceptedOffer: boolean;
  offerAccepted: boolean;
  ready: boolean;
  summary: string;
  offerId: string | null;
  offerNumber: string | null;
};

export const ADMISSION_CONFIRMATION_STATUSES = ["CONFIRMED", "CANCELLED"] as const;
export type AdmissionConfirmationStatus =
  (typeof ADMISSION_CONFIRMATION_STATUSES)[number];

export const ADMISSION_CONFIRMATION_STATUS_LABELS: Record<
  AdmissionConfirmationStatus,
  string
> = {
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
};

export type AdmissionConfirmation = {
  id: string;
  institution_id: string;
  application_id: string;
  applicant_id: string;
  admission_program_offering_id: string;
  awarding_university_id: string | null;
  /** Academic destination campus stamp for handover; not a staff permission boundary. */
  campus_id?: string | null;
  selection_decision_id: string;
  accepted_offer_id: string;
  admission_number: string;
  status: AdmissionConfirmationStatus;
  confirmed_at: string;
  confirmed_by: string;
  confirmation_remarks: string | null;
  outstanding_conditions: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  snapshot_applicant_name: string;
  snapshot_application_number: string;
  snapshot_programme_name: string;
  snapshot_intake_name: string | null;
  snapshot_cycle_name: string | null;
  snapshot_institution_name: string | null;
  snapshot_awarding_university_name: string | null;
  snapshot_awarding_university_code: string | null;
  snapshot_offer_number: string;
  snapshot_offer_version: number;
  letter_html: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionConfirmationEvent = {
  id: string;
  institution_id: string;
  confirmation_id: string;
  event_type: string;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export type AdmissionConfirmationDetailedReadiness = {
  applicationReady: boolean;
  documentsReady: boolean;
  eligibilityReady: boolean;
  assessmentReady: boolean;
  interviewReady: boolean;
  selectionReady: boolean;
  offerReady: boolean;
  capacityReady: boolean;
  ready: boolean;
  applicationStatus: string | null;
  documentsSummary: string;
  eligibilityStatus: AdmissionEligibilityReviewStatus | null;
  eligibilityCondition: string | null;
  assessmentSummary: string;
  interviewSummary: string;
  selectionDecision: AdmissionSelectionDecisionStatus | null;
  offerStatus: AdmissionOfferStatus | null;
  offerId: string | null;
  offerNumber: string | null;
  seatCapacity: number | null;
  confirmedSeats: number;
  remainingSeats: number | null;
  blockers: string[];
};

export const ADMISSION_STUDENT_HANDOVER_STATUSES = [
  "PENDING",
  "COMPLETED",
  "FAILED",
  "NEEDS_REVIEW",
  "NEEDS_RETRY",
] as const;
export type AdmissionStudentHandoverStatus =
  (typeof ADMISSION_STUDENT_HANDOVER_STATUSES)[number];

export const ADMISSION_STUDENT_HANDOVER_STATUS_LABELS: Record<
  AdmissionStudentHandoverStatus,
  string
> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  FAILED: "Failed",
  NEEDS_REVIEW: "Needs review",
  NEEDS_RETRY: "Needs retry",
};

export type AdmissionStudentHandover = {
  id: string;
  institution_id: string;
  admission_confirmation_id: string;
  application_id: string;
  applicant_id: string;
  user_id: string | null;
  resolved_user_id: string | null;
  student_profile_id: string | null;
  admission_program_offering_id: string;
  programme_id: string | null;
  academic_batch_id: string | null;
  academic_semester_id: string | null;
  academic_section_id: string | null;
  academic_enrollment_id: string | null;
  status: AdmissionStudentHandoverStatus;
  failure_code: string | null;
  failure_reason: string | null;
  attempt_count: number;
  last_attempt_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionStudentHandoverEvent = {
  id: string;
  institution_id: string;
  handover_id: string;
  event_type: string;
  reason: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
};

export const ADMISSION_OFFERING_ACADEMIC_MAPPING_STATUSES = [
  "ACTIVE",
  "INACTIVE",
] as const;
export type AdmissionOfferingAcademicMappingStatus =
  (typeof ADMISSION_OFFERING_ACADEMIC_MAPPING_STATUSES)[number];

export type AdmissionOfferingAcademicMapping = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  awarding_university_id: string | null;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  status: AdmissionOfferingAcademicMappingStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export const ADMISSION_AWARDING_UNIVERSITY_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionAwardingUniversityStatus =
  (typeof ADMISSION_AWARDING_UNIVERSITY_STATUSES)[number];

export type AdmissionAwardingUniversity = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  country: string | null;
  status: AdmissionAwardingUniversityStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionProgramOfferingUniversity = {
  id: string;
  institution_id: string;
  admission_program_offering_id: string;
  awarding_university_id: string;
  status: "ACTIVE" | "INACTIVE";
  seat_capacity: number | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  university_code?: string;
  university_name?: string;
};

export const ADMISSION_IDENTITY_RESOLUTION_STATUSES = [
  "LINKED",
  "UNIQUE_MATCH",
  "NEW_USER_REQUIRED",
  "AMBIGUOUS",
  "CONFLICT",
  "CROSS_INSTITUTION",
] as const;
export type AdmissionIdentityResolutionStatus =
  (typeof ADMISSION_IDENTITY_RESOLUTION_STATUSES)[number];

export const ADMISSION_IDENTITY_RESOLUTION_STATUS_LABELS: Record<
  AdmissionIdentityResolutionStatus,
  string
> = {
  LINKED: "Linked user",
  UNIQUE_MATCH: "Unique match",
  NEW_USER_REQUIRED: "New user required",
  AMBIGUOUS: "Ambiguous",
  CONFLICT: "Conflict",
  CROSS_INSTITUTION: "Cross-institution",
};

export type AdmissionIdentityMatchedBy =
  | "USER_LINK"
  | "EMAIL"
  | "PHONE"
  | "EMAIL_AND_PHONE";

export type AdmissionIdentityResolution = {
  status: AdmissionIdentityResolutionStatus;
  userId: string | null;
  matchedBy: AdmissionIdentityMatchedBy | null;
  candidateUserIds: string[];
  notes: string[];
};

export const ADMISSION_STUDENT_HANDOVER_BLOCKER_CODES = [
  "CONFIRMATION_NOT_CONFIRMED",
  "APPLICANT_EMAIL_MISSING",
  "APPLICANT_MOBILE_MISSING",
  "IDENTITY_AMBIGUOUS",
  "IDENTITY_CONFLICT",
  "IDENTITY_CROSS_INSTITUTION",
  "ACADEMIC_BATCH_MAPPING_MISSING",
  "USER_INACTIVE",
  "HANDOVER_NEEDS_REVIEW",
] as const;
export type AdmissionStudentHandoverBlockerCode =
  (typeof ADMISSION_STUDENT_HANDOVER_BLOCKER_CODES)[number];

export type AdmissionStudentHandoverBlocker = {
  code: AdmissionStudentHandoverBlockerCode | string;
  message: string;
};

/** Expanded Phase 9 readiness. Prefer this name; StudentHandoverReadiness is an alias. */
export type AdmissionHandoverArtifactState = "CREATED" | "LINKED" | "NOT_CREATED" | "UNKNOWN";

export type AdmissionHandoverReconciliation = {
  handoverStatus: AdmissionStudentHandoverStatus | null;
  userState: AdmissionHandoverArtifactState;
  studentProfileState: AdmissionHandoverArtifactState;
  academicEnrollmentState: AdmissionHandoverArtifactState;
  resolvedUserId: string | null;
  userId: string | null;
  studentProfileId: string | null;
  academicEnrollmentId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  attemptCount: number;
  lastAttemptAt: string | null;
  canRetry: boolean;
};

export type AdmissionStudentHandoverReadiness = {
  confirmationConfirmed: boolean;
  confirmationId: string | null;
  admissionNumber: string | null;
  applicantId: string | null;
  applicantEmail: string | null;
  applicantMobile: string | null;
  linkedUserId: string | null;
  programmeOfferingId: string | null;
  programmeId: string | null;
  institutionId: string | null;
  existingStudentLikely: boolean;
  ready: boolean;
  summary: string;
  identityNotes: string[];
  blockers: AdmissionStudentHandoverBlocker[];
  identity: AdmissionIdentityResolution | null;
  mappingPresent: boolean;
  mappingId: string | null;
  handover: AdmissionStudentHandover | null;
  handoverStatus: AdmissionStudentHandoverStatus | null;
  registerNumberPreview: string | null;
  canExecute: boolean;
  reconciliation: AdmissionHandoverReconciliation | null;
};

export type StudentHandoverReadiness = AdmissionStudentHandoverReadiness;

export type AdmissionApplicationHandoverPanel = {
  readiness: AdmissionStudentHandoverReadiness;
  handover: AdmissionStudentHandover | null;
  events: AdmissionStudentHandoverEvent[];
  canExecute: boolean;
};

export const ADMISSION_POST_HANDOVER_ACADEMIC_IMPACTS = [
  "CLOSE_ACTIVE_ENROLMENT",
] as const;
export type AdmissionPostHandoverAcademicImpact =
  (typeof ADMISSION_POST_HANDOVER_ACADEMIC_IMPACTS)[number];

export const ADMISSION_POST_HANDOVER_ACADEMIC_IMPACT_LABELS: Record<
  AdmissionPostHandoverAcademicImpact,
  string
> = {
  CLOSE_ACTIVE_ENROLMENT: "Close active academic enrolment (ACTIVE → CLOSED)",
};

export type AdmissionCancellationContext = {
  confirmationId: string;
  confirmationStatus: AdmissionConfirmationStatus;
  handoverCompleted: boolean;
  handoverId: string | null;
  handoverStatus: AdmissionStudentHandoverStatus | null;
  userId: string | null;
  studentProfileId: string | null;
  academicEnrollmentId: string | null;
  academicEnrollmentStatus: "ACTIVE" | "CLOSED" | null;
  studentRegisterNumber: string | null;
  studentFullName: string | null;
};

export type AdmissionApplicationConfirmationPanel = {
  readiness: AdmissionConfirmationDetailedReadiness;
  confirmation: AdmissionConfirmation | null;
  events: AdmissionConfirmationEvent[];
  canConfirm: boolean;
  cancellationContext?: AdmissionCancellationContext | null;
};

export type AdmissionConfirmationListItem = AdmissionConfirmation & {
  applicant_name?: string | null;
  application_number?: string | null;
  programme_code?: string | null;
  programme_name?: string | null;
  /** Present when filter status is READY (no confirmation row yet). */
  ready_application?: boolean;
  handover_status?: AdmissionStudentHandoverStatus | null;
  handover_id?: string | null;
  student_profile_id?: string | null;
  handover_completed_at?: string | null;
  /** Compact Academics placement summary from handover batch/semester/section. */
  academic_mapping_summary?: string | null;
  snapshot_campus_name?: string | null;
  snapshot_campus_code?: string | null;
};

export type AdmissionApplicationSelectionPanel = {
  readiness: AdmissionSelectionReadiness;
  decision: AdmissionSelectionDecision | null;
  events: AdmissionSelectionEvent[];
  interviewRecommendation: AdmissionInterviewFinalRecommendation | null;
};

/**
 * Operational Selected Students workspace row (list service projection).
 * One row per SELECTED application (offers are deduplicated to one authoritative status).
 */
export type AdmissionSelectedStudentListItem = {
  application_id: string;
  application_number: string;
  student_name: string;
  programme_id: string | null;
  programme_code: string;
  programme_name: string;
  intake_id: string | null;
  intake_code: string;
  awarding_university_id: string | null;
  awarding_university_name: string | null;
  awarding_university_code: string | null;
  selection_decision: AdmissionSelectionDecisionStatus;
  selection_decided_at: string | null;
  offer_id: string | null;
  offer_number: string | null;
  offer_status: AdmissionOfferStatus | null;
  /** Non-overlapping offer bucket for active KPI filters. */
  offer_bucket: "AWAITING_OFFER" | "OFFER_OPEN" | "OFFER_ACCEPTED";
  confirmation_status: AdmissionConfirmationStatus | null;
  confirmation_label: string;
  handover_status: string | null;
  assigned_counsellor_id: string | null;
  assigned_counsellor_name: string | null;
  /** ACTIVE = selected not confirmed; HISTORY = confirmed / handed-over / cancelled app. */
  scope: "ACTIVE" | "HISTORY";
  next_action: string;
};

export type AdmissionApplicationOfferPanel = {
  offers: AdmissionOffer[];
  confirmation: AdmissionConfirmationReadiness;
  selectionDecision: AdmissionSelectionDecisionStatus | null;
};

export const ADMISSION_COUNSELLOR_DISCUSSION_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;
export type AdmissionCounsellorDiscussionStatus =
  (typeof ADMISSION_COUNSELLOR_DISCUSSION_STATUSES)[number];

export const ADMISSION_COUNSELLOR_DISCUSSION_STATUS_LABELS: Record<
  AdmissionCounsellorDiscussionStatus,
  string
> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const ADMISSION_DISCUSSION_MEETING_MODES = ["ONLINE", "IN_PERSON", "PHONE"] as const;
export type AdmissionDiscussionMeetingMode = (typeof ADMISSION_DISCUSSION_MEETING_MODES)[number];

export type AdmissionCounsellorDiscussion = {
  id: string;
  institution_id: string;
  application_id: string;
  status: AdmissionCounsellorDiscussionStatus;
  scheduled_at: string | null;
  meeting_mode: AdmissionDiscussionMeetingMode | null;
  meeting_link: string | null;
  meeting_venue: string | null;
  interest_level: string | null;
  concerns: string | null;
  recommendation: string | null;
  next_action_notes: string | null;
  remarks: string | null;
  discussed_by: string | null;
  discussed_at: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type AdmissionApplicationCounsellorPanel = {
  discussion: AdmissionCounsellorDiscussion | null;
};

/** Operational counselling workspace row (list service projection). */
export type AdmissionCounsellorDiscussionListItem = {
  application_id: string;
  application_number: string;
  student_name: string;
  programme_id: string | null;
  programme_code: string;
  programme_name: string;
  intake_id: string | null;
  intake_code: string;
  awarding_university_id: string | null;
  awarding_university_name: string | null;
  awarding_university_code: string | null;
  assigned_counsellor_id: string | null;
  assigned_counsellor_name: string | null;
  discussion_id: string | null;
  discussion_status: AdmissionCounsellorDiscussionStatus | null;
  /** Derived workspace bucket (Awaiting is not a DB status). */
  queue_status: "AWAITING" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
  scheduled_at: string | null;
  completed_at: string | null;
  last_activity: string;
  next_action: string;
  next_action_notes: string | null;
};

export const ADMISSION_FEE_DISCUSSION_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;
export type AdmissionFeeDiscussionStatus = (typeof ADMISSION_FEE_DISCUSSION_STATUSES)[number];

export const ADMISSION_FEE_DISCUSSION_STATUS_LABELS: Record<
  AdmissionFeeDiscussionStatus,
  string
> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export type AdmissionFeeDiscussion = {
  id: string;
  institution_id: string;
  application_id: string;
  status: AdmissionFeeDiscussionStatus;
  scheduled_at: string | null;
  meeting_mode: AdmissionDiscussionMeetingMode | null;
  meeting_link: string | null;
  meeting_venue: string | null;
  proposed_amount: number | null;
  agreed_amount: number | null;
  currency_code: string;
  scholarship_notes: string | null;
  payment_plan_notes: string | null;
  interest_level: string | null;
  remarks: string | null;
  discussed_by: string | null;
  discussed_at: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type AdmissionApplicationFeePanel = {
  discussion: AdmissionFeeDiscussion | null;
};

/**
 * Operational fee-discussion workspace row (list service projection).
 * Does not include amounts, scholarship notes, payment-plan notes, or remarks.
 */
export type AdmissionFeeDiscussionListItem = {
  application_id: string;
  application_number: string;
  student_name: string;
  programme_id: string | null;
  programme_code: string;
  programme_name: string;
  intake_id: string | null;
  intake_code: string;
  awarding_university_id: string | null;
  awarding_university_name: string | null;
  awarding_university_code: string | null;
  assigned_counsellor_id: string | null;
  assigned_counsellor_name: string | null;
  discussion_id: string | null;
  discussion_status: AdmissionFeeDiscussionStatus | null;
  /** Derived workspace bucket (Awaiting is not a DB status). */
  queue_status: "AWAITING" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
  scheduled_at: string | null;
  completed_at: string | null;
  last_activity: string;
  next_action: string;
};

export function isAdmissionOfferLogicallyExpired(
  offer: Pick<AdmissionOffer, "status" | "valid_until">,
  nowMs = Date.now(),
) {
  if (offer.status !== "ISSUED") return false;
  if (!offer.valid_until) return false;
  const until = new Date(offer.valid_until).getTime();
  return Number.isFinite(until) && until < nowMs;
}

// ---------------------------------------------------------------------------
// Bulk Lead Intake + Assignment Engine
// ---------------------------------------------------------------------------

export const ADMISSION_LEAD_IMPORT_BATCH_STATUSES = [
  "PREVIEWED",
  "IMPORTING",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
] as const;
export type AdmissionLeadImportBatchStatus =
  (typeof ADMISSION_LEAD_IMPORT_BATCH_STATUSES)[number];

export const ADMISSION_LEAD_IMPORT_ROW_STATUSES = [
  "VALID",
  "DUPLICATE",
  "NEEDS_REVIEW",
  "INVALID",
  "ACCEPTED",
  "SKIPPED",
] as const;
export type AdmissionLeadImportRowStatus =
  (typeof ADMISSION_LEAD_IMPORT_ROW_STATUSES)[number];

export const ADMISSION_LEAD_ASSIGNMENT_MODES = [
  "MANUAL",
  "ROUND_ROBIN",
  "LOAD_BALANCED",
  "PROGRAMME_BASED",
] as const;
export type AdmissionLeadAssignmentMode = (typeof ADMISSION_LEAD_ASSIGNMENT_MODES)[number];

export const ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS: Record<
  AdmissionLeadAssignmentMode,
  string
> = {
  MANUAL: "Manual",
  ROUND_ROBIN: "Round robin",
  LOAD_BALANCED: "Load balanced",
  PROGRAMME_BASED: "Programme based",
};

export const ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES = ["MANUAL", "LOAD_BALANCED"] as const;
export type AdmissionLeadAssignmentFallbackMode =
  (typeof ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES)[number];

export const ADMISSION_LEAD_ASSIGNMENT_PROGRAMME_RULE_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AdmissionLeadAssignmentProgrammeRuleStatus =
  (typeof ADMISSION_LEAD_ASSIGNMENT_PROGRAMME_RULE_STATUSES)[number];

export const ADMISSION_LEAD_ASSIGNMENT_EVENT_TYPES = [
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "ASSIGNMENT_ENGINE_APPLIED",
  "LEAD_IMPORTED",
  "IMPORT_DUPLICATE",
  "IMPORT_INVALID",
] as const;
export type AdmissionLeadAssignmentEventType =
  (typeof ADMISSION_LEAD_ASSIGNMENT_EVENT_TYPES)[number];

/**
 * Leads still in these statuses count toward a counsellor's active workload
 * for LOAD_BALANCED assignment and dashboard "open leads" queues.
 */
export const ACTIVE_WORKLOAD_STATUSES: AdmissionLeadStatus[] = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "QUALIFIED",
];

export const ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES = [
  "UNASSIGNED",
  "FIXED_STAFF",
  "COUNSELLOR_COLUMN",
] as const;
export type AdmissionLeadImportAssignmentStrategy =
  (typeof ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGIES)[number];

export const ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS: Record<
  AdmissionLeadImportAssignmentStrategy,
  string
> = {
  UNASSIGNED: "Leave unassigned",
  FIXED_STAFF: "Assign all to one team member",
  COUNSELLOR_COLUMN: "Use counsellor column from file",
};

export type AdmissionLeadImportBatch = {
  id: string;
  institution_id: string;
  source_filename: string;
  fixed_source: string | null;
  /** Present after migration; may be absent until applied — see column_mapping.__importAssignment. */
  assignment_strategy?: AdmissionLeadImportAssignmentStrategy | null;
  fixed_assignee_user_id?: string | null;
  column_mapping?: Record<string, unknown> | null;
  status: AdmissionLeadImportBatchStatus;
  total_rows: number;
  valid_rows: number;
  duplicate_rows: number;
  invalid_rows: number;
  /** Present after NEEDS_REVIEW migration; optional enrichment awaiting resolution. */
  needs_review_rows?: number;
  accepted_rows: number;
  processed_rows: number;
  failed_rows: number;
  last_heartbeat_at: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  failure_message: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  /**
   * Operational data scope (REAL/TEST). Nullable in schema; the chunk processor
   * requires a non-null batch scope before creating leads.
   */
  scope_id: string | null;
  created_at: string;
  updated_at: string;
};

export type AdmissionLeadImportRowNormalizedPayload = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  mobile: string;
  email: string | null;
  programmeId: string | null;
  admissionProgramOfferingId: string | null;
  source: string;
  counsellorUserId: string | null;
  enquirySummary: string | null;
  /** Prior / feeder college name (optional free text). */
  collegeName: string | null;
  /** Prior degree / department / qualification (optional free text). */
  collegeDegree: string | null;
  unresolved?: {
    programmeCode?: string | null;
    offeringCode?: string | null;
    counsellorEmail?: string | null;
    sourceRaw?: string | null;
    emailRaw?: string | null;
  };
};

export type AdmissionLeadImportRow = {
  id: string;
  institution_id: string;
  batch_id: string;
  row_number: number;
  status: AdmissionLeadImportRowStatus;
  validation_reason: string | null;
  match_reason: string | null;
  existing_lead_id: string | null;
  created_lead_id: string | null;
  assigned_to_user_id: string | null;
  /** Operational data scope; must match parent batch when set. */
  scope_id?: string | null;
  sanitized_payload: Record<string, string>;
  normalized_payload: Partial<AdmissionLeadImportRowNormalizedPayload>;
  created_at: string;
};

export type AdmissionLeadImportPreviewSummary = {
  batchId: string;
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  needsReviewRows: number;
  invalidRows: number;
};

export const ADMISSION_LEAD_IMPORT_PAGE_SIZES = [50, 100, 200] as const;

export type AdmissionLeadImportRowFilter = "all" | "ready" | "duplicates" | "review" | "invalid" | "failed" | "imported";

export type AdmissionLeadImportPage = {
  filter?: AdmissionLeadImportRowFilter;
  filteredTotal?: number;
  batch: AdmissionLeadImportBatch;
  rows: AdmissionLeadImportRow[];
  counts: {
    total: number;
    ready: number;
    needsReview: number;
    duplicates: number;
    matchedExisting: number;
    invalid: number;
    failed: number;
    accepted: number;
    processed: number;
    assigned: number;
  };
  page: number;
  pageSize: (typeof ADMISSION_LEAD_IMPORT_PAGE_SIZES)[number];
  totalPages: number;
};

export type AdmissionLeadAssignmentSettings = {
  institution_id: string;
  mode: AdmissionLeadAssignmentMode;
  fallback_mode: AdmissionLeadAssignmentFallbackMode;
  /** Optional first-contact SLA; null = not configured (no invented timing). */
  first_contact_sla_minutes?: number | null;
  updated_at: string;
  updated_by: string | null;
};

export type AdmissionLeadAssignmentProgrammeRule = {
  id: string;
  institution_id: string;
  programme_id: string | null;
  admission_program_offering_id: string | null;
  assignee_user_id: string;
  status: AdmissionLeadAssignmentProgrammeRuleStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type AdmissionLeadAssignmentProgrammeRuleListItem = AdmissionLeadAssignmentProgrammeRule & {
  programme_code: string | null;
  programme_name: string | null;
  offering_label: string | null;
  assignee_name: string | null;
  assignee_email: string | null;
};

export type AdmissionLeadAssignmentEvent = {
  id: string;
  institution_id: string;
  lead_id: string;
  event_type: AdmissionLeadAssignmentEventType;
  previous_owner_user_id: string | null;
  new_owner_user_id: string | null;
  assignment_mode: AdmissionLeadAssignmentMode | null;
  reason: string | null;
  import_batch_id: string | null;
  operation_batch_id?: string | null;
  admin_remarks?: string | null;
  expected_previous_owner_user_id?: string | null;
  performed_by: string | null;
  performed_at: string;
  performed_by_name?: string | null;
  previous_owner_name?: string | null;
  new_owner_name?: string | null;
  lead_number?: string | null;
  lead_name?: string | null;
  lead_source?: string | null;
  lead_programme_id?: string | null;
  lead_programme_code?: string | null;
  lead_programme_name?: string | null;
  lead_current_owner_user_id?: string | null;
  lead_current_owner_name?: string | null;
};

export const ADMISSION_REASSIGNMENT_STATUS_FILTERS = [
  "ALL",
  "REASSIGNED",
  "INITIAL_ASSIGNED",
  "UNASSIGNED",
] as const;

export type AdmissionReassignmentStatusFilter =
  (typeof ADMISSION_REASSIGNMENT_STATUS_FILTERS)[number];

export type AssignmentHistoryFilterOptions = {
  previousAssignees: Array<{ id: string; full_name: string }>;
  newAssignees: Array<{ id: string; full_name: string }>;
  reassignedBy: Array<{ id: string; full_name: string }>;
  sources: Array<{ code: string; name: string }>;
  programmes: Array<{ id: string; code: string; name: string }>;
};

export type AdmissionLeadEligibleCounsellor = {
  id: string;
  full_name: string;
  email: string;
  role_code: string;
};

// ---------------------------------------------------------------------------
// CRM Operations: Follow-up lifecycle + Calls + Tasks + Work Queue
// ---------------------------------------------------------------------------

export const ADMISSION_LEAD_FOLLOWUP_STATUSES = ["OPEN", "COMPLETED", "CANCELLED"] as const;
export type AdmissionLeadFollowupStatus = (typeof ADMISSION_LEAD_FOLLOWUP_STATUSES)[number];

export const ADMISSION_LEAD_FOLLOWUP_STATUS_LABELS: Record<
  AdmissionLeadFollowupStatus,
  string
> = {
  OPEN: "Open",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const ADMISSION_LEAD_CALL_OUTCOMES = [
  "ATTEMPTED",
  "CONNECTED",
  "NO_ANSWER",
  "BUSY",
  "CALLBACK_REQUESTED",
  "VOICEMAIL",
  "NOT_INTERESTED",
  "INTERESTED",
  "WRONG_NUMBER",
  "FOLLOW_UP_REQUIRED",
  "CALL_DISCONNECTED",
  "SWITCH_OFF",
] as const;
export type AdmissionLeadCallOutcome = (typeof ADMISSION_LEAD_CALL_OUTCOMES)[number];

export const ADMISSION_LEAD_CALL_OUTCOME_LABELS: Record<AdmissionLeadCallOutcome, string> = {
  ATTEMPTED: "Attempted",
  CONNECTED: "Connected",
  NO_ANSWER: "No Answer",
  BUSY: "Busy",
  CALLBACK_REQUESTED: "Call Back Requested",
  VOICEMAIL: "Voicemail",
  NOT_INTERESTED: "Not Interested",
  INTERESTED: "Interested",
  WRONG_NUMBER: "Wrong Number",
  FOLLOW_UP_REQUIRED: "Follow-Up Required",
  CALL_DISCONNECTED: "Call Disconnected",
  SWITCH_OFF: "Switch Off",
};

/** Lead Desk “Log call outcome” dropdown only — labels with short guidance text. */
export const LEAD_LIST_CALL_OUTCOME_OPTIONS: ReadonlyArray<{
  value: AdmissionLeadCallOutcome;
  label: string;
  description: string;
}> = [
  { value: "NO_ANSWER", label: "No Answer", description: "Recipient did not answer." },
  { value: "BUSY", label: "Busy", description: "Recipient's line was busy." },
  { value: "VOICEMAIL", label: "Voicemail", description: "Call went to voicemail." },
  {
    value: "CALLBACK_REQUESTED",
    label: "Call Back Requested",
    description: "Recipient asked to be contacted later.",
  },
  {
    value: "NOT_INTERESTED",
    label: "Not Interested",
    description: "Recipient declined the offer.",
  },
  { value: "INTERESTED", label: "Interested", description: "Recipient showed interest." },
  { value: "WRONG_NUMBER", label: "Wrong Number", description: "Incorrect contact number." },
  {
    value: "FOLLOW_UP_REQUIRED",
    label: "Follow-Up Required",
    description: "Further communication is needed.",
  },
  {
    value: "CALL_DISCONNECTED",
    label: "Call Disconnected",
    description: "Call ended unexpectedly.",
  },
  { value: "SWITCH_OFF", label: "Switch Off", description: "" },
];

export const ADMISSION_CRM_TASK_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type AdmissionCrmTaskStatus = (typeof ADMISSION_CRM_TASK_STATUSES)[number];

export const ADMISSION_CRM_TASK_STATUS_LABELS: Record<AdmissionCrmTaskStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const ADMISSION_CRM_TASK_OPEN_STATUSES: AdmissionCrmTaskStatus[] = [
  "OPEN",
  "IN_PROGRESS",
];

export type AdmissionLeadFollowupRecord = AdmissionLeadFollowup & {
  status: AdmissionLeadFollowupStatus;
  due_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  updated_at: string;
  updated_by: string | null;
  lead_first_name?: string;
  lead_middle_name?: string | null;
  lead_last_name?: string;
  lead_number?: string;
  assigned_to_user_id?: string | null;
  assigned_to_name?: string | null;
  programme_id?: string | null;
  programme_code?: string | null;
  programme_name?: string | null;
};

export type AdmissionLeadCall = {
  id: string;
  institution_id: string;
  lead_id: string;
  staff_user_id: string;
  called_at: string;
  outcome: AdmissionLeadCallOutcome;
  duration_seconds: number | null;
  remarks: string | null;
  created_by: string | null;
  created_at: string;
  staff_name?: string | null;
  lead_first_name?: string;
  lead_middle_name?: string | null;
  lead_last_name?: string;
  lead_number?: string;
  lead_mobile?: string | null;
  /** Earliest open follow-up due_at for this lead (loaded for Calls page). */
  next_follow_up_at?: string | null;
};

export type AdmissionCallsOutcomeBreakdown = Record<AdmissionLeadCallOutcome, number>;

export type AdmissionCallsCounsellorStat = {
  staffUserId: string;
  staffName: string;
  calls: number;
  connected: number;
  callbackRequested: number;
  uniqueLeads: number;
};

export type AdmissionCallsDailyPoint = {
  date: string; // YYYY-MM-DD UTC
  calls: number;
};

export type AdmissionCallsSummary = {
  totalCalls: number;
  connected: number;
  connectedRate: number | null;
  noAnswer: number;
  callbackRequired: number;
  uniqueLeads: number;
  averageDurationSeconds: number | null;
  outcomeBreakdown: AdmissionCallsOutcomeBreakdown;
  counsellorStats: AdmissionCallsCounsellorStat[];
  dailyTrend: AdmissionCallsDailyPoint[];
};

export type AdmissionCallsListResult = {
  rows: AdmissionLeadCall[];
  total: number;
  page: number;
  pageSize: number;
  summary: AdmissionCallsSummary;
};

export type AdmissionCrmTask = {
  id: string;
  institution_id: string;
  lead_id: string | null;
  title: string;
  description: string | null;
  assigned_to_user_id: string;
  due_at: string | null;
  status: AdmissionCrmTaskStatus;
  completed_at: string | null;
  completed_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  assigned_to_name?: string | null;
  assigned_to_email?: string | null;
  lead_first_name?: string | null;
  lead_middle_name?: string | null;
  lead_last_name?: string | null;
  lead_number?: string | null;
};

export const ADMISSION_WORK_QUEUE_SCOPES = ["MY", "TEAM"] as const;
export type AdmissionWorkQueueScope = (typeof ADMISSION_WORK_QUEUE_SCOPES)[number];

export const ADMISSION_WORK_QUEUE_BUCKETS = ["TODAY", "OVERDUE", "UPCOMING", "COMPLETED"] as const;
export type AdmissionWorkQueueBucket = (typeof ADMISSION_WORK_QUEUE_BUCKETS)[number];

export const ADMISSION_WORK_QUEUE_ACTIVITY_TYPES = ["FOLLOW_UP", "TASK"] as const;
export type AdmissionWorkQueueActivityType = (typeof ADMISSION_WORK_QUEUE_ACTIVITY_TYPES)[number];

export type AdmissionWorkQueueItem = {
  id: string;
  activityType: AdmissionWorkQueueActivityType;
  followUpType: AdmissionLeadFollowupType | null;
  title: string;
  status: AdmissionLeadFollowupStatus | AdmissionCrmTaskStatus;
  dueAt: string | null;
  leadId: string | null;
  leadNumber: string | null;
  leadName: string | null;
  programmeCode: string | null;
  programmeName: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  createdAt: string;
};

export type AdmissionWorkQueueQuery = {
  scope: AdmissionWorkQueueScope;
  bucket: AdmissionWorkQueueBucket;
  counsellorId: string;
  programmeId: string;
  activityType: AdmissionWorkQueueActivityType | "ALL";
  status: string;
  date: string;
};

export type AdmissionWorkQueueCounts = Record<AdmissionWorkQueueBucket, number>;

/**
 * Overdue = status OPEN and due_at strictly before now. Completed/cancelled items
 * are never considered overdue, regardless of due_at.
 */
export function isFollowupOverdue(
  row: Pick<AdmissionLeadFollowupRecord, "status" | "due_at">,
  nowMs = Date.now(),
) {
  if (row.status !== "OPEN") return false;
  if (!row.due_at) return false;
  const due = new Date(row.due_at).getTime();
  return Number.isFinite(due) && due < nowMs;
}

export function isCrmTaskOverdue(
  row: Pick<AdmissionCrmTask, "status" | "due_at">,
  nowMs = Date.now(),
) {
  if (!ADMISSION_CRM_TASK_OPEN_STATUSES.includes(row.status)) return false;
  if (!row.due_at) return false;
  const due = new Date(row.due_at).getTime();
  return Number.isFinite(due) && due < nowMs;
}


// ---------------------------------------------------------------------------
// Lead Source Integrations
// ---------------------------------------------------------------------------

export const ADMISSION_INTEGRATION_PROVIDERS = [
  "META_LEAD_ADS",
  "GOOGLE_ADS_LEAD_FORMS",
  "GOOGLE_SHEETS",
  "WEBSITE_API",
] as const;
export type AdmissionIntegrationProvider = (typeof ADMISSION_INTEGRATION_PROVIDERS)[number];

/** Lead-portal providers (not auto-ensured; created when an Admin connects them). */
export const ADMISSION_PORTAL_PROVIDERS = [
  "SHIKSHA",
  "COLLEGEDUNIA",
  "CAREERS360",
  "COLLEGEDEKHO",
  "GETMYUNI",
  "OTHER_LEAD_SOURCE",
  "VENDOR_PORTAL",
] as const;
export type AdmissionPortalProvider = (typeof ADMISSION_PORTAL_PROVIDERS)[number];

export type AdmissionIntegrationDbProvider =
  | AdmissionIntegrationProvider
  | AdmissionPortalProvider;

export const ADMISSION_INTEGRATION_PROVIDER_LABELS: Record<AdmissionIntegrationProvider, string> = {
  META_LEAD_ADS: "Meta Lead Ads",
  GOOGLE_ADS_LEAD_FORMS: "Google Ads Lead Forms",
  GOOGLE_SHEETS: "Google Sheets",
  WEBSITE_API: "Website / API",
};

export const ADMISSION_PORTAL_PROVIDER_LABELS: Record<AdmissionPortalProvider, string> = {
  SHIKSHA: "Shiksha",
  COLLEGEDUNIA: "Collegedunia",
  CAREERS360: "Careers360",
  COLLEGEDEKHO: "CollegeDekho",
  GETMYUNI: "GetMyUni",
  OTHER_LEAD_SOURCE: "Other Lead Source",
  VENDOR_PORTAL: "Vendor Portal",
};

export const ADMISSION_INTEGRATION_STATUSES = [
  "CONNECTED",
  "DISCONNECTED",
  "ERROR",
  "DISABLED",
] as const;
export type AdmissionIntegrationStatus = (typeof ADMISSION_INTEGRATION_STATUSES)[number];

/**
 * Intake receipt state model. A receipt is persisted as RECEIVED before any
 * processing, moves to PROCESSING for exactly one attempt at a time, and ends
 * in a terminal or retryable state. FAILED = temporary internal error
 * (retryable); SUCCESS_BATCH is legacy.
 */
export const ADMISSION_INTAKE_RESULTS = [
  "RECEIVED",
  "PROCESSING",
  "CREATED",
  "DUPLICATE",
  "AMBIGUOUS_DUPLICATE",
  "INVALID",
  "FAILED",
  "PROVIDER_ERROR",
  "AUTH_ERROR",
  "RATE_LIMITED",
  "PERMANENT_FAILURE",
  "TEST_EVENT",
  "SUCCESS_BATCH",
] as const;
export type AdmissionIntakeResultCode = (typeof ADMISSION_INTAKE_RESULTS)[number];

export const ADMISSION_INTAKE_RESULT_LABELS: Record<AdmissionIntakeResultCode, string> = {
  RECEIVED: "Received",
  PROCESSING: "Processing",
  CREATED: "Created",
  DUPLICATE: "Duplicate",
  AMBIGUOUS_DUPLICATE: "Needs Review",
  INVALID: "Invalid",
  FAILED: "Temporary Failure",
  PROVIDER_ERROR: "Provider Error",
  AUTH_ERROR: "Auth Error",
  RATE_LIMITED: "Rate Limited",
  PERMANENT_FAILURE: "Permanent Failure",
  TEST_EVENT: "Test Event",
  SUCCESS_BATCH: "Success (batch)",
};

export const ADMISSION_INTAKE_ERROR_CATEGORIES = [
  "INVALID_DATA",
  "AUTH_ERROR",
  "PROVIDER_ERROR",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "PERMANENT_FAILURE",
  "DUPLICATE",
  "TEST_EVENT",
  "SUCCESS",
] as const;
export type AdmissionIntakeErrorCategory = (typeof ADMISSION_INTAKE_ERROR_CATEGORIES)[number];

/** Non-PII provider reference persisted on the receipt (never tokens/keys). */
export type AdmissionIntakeReceiptRef = Record<string, string | number | boolean | null>;

export type AdmissionLeadIntakePayload = {
  institutionId: string;
  provider: AdmissionIntegrationProvider | AdmissionPortalProvider | "MANUAL_IMPORT";
  integrationId?: string | null;
  idempotencyKey: string;
  externalLeadId?: string | null;
  formOrCampaign?: string | null;
  /** Optional vendor batch membership — suppresses individual vendor emails. */
  batchId?: string | null;
  /** Excel import provenance, separate from the vendor integration-batch FK. */
  importBatchId?: string | null;
  /** When set, intake receipt is attributed to this admission_vendors row (Vendor Portal). */
  vendorId?: string | null;
  source: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  mobile: string;
  email?: string | null;
  programmeId?: string | null;
  admissionProgramOfferingId?: string | null;
  programmeCode?: string | null;
  offeringCode?: string | null;
  enquirySummary?: string | null;
  preferredAssigneeId?: string | null;
  /**
   * When true, skip auto-assignment and leave the newly created lead unassigned
   * even if institution routing mode would otherwise assign.
   */
  forceUnassigned?: boolean;
  receivedAt?: string | null;
  /** Safe non-PII metadata only (form id, campaign id). Never tokens. */
  metadata?: Record<string, string | number | boolean | null> | null;
  /** Provider marked this submission as a test (recorded, never becomes a lead). */
  isTest?: boolean;
  /** Non-PII provider reference stored on the receipt for re-processing. */
  receiptRef?: AdmissionIntakeReceiptRef | null;
};

export type AdmissionLeadIntakeResult = {
  result: AdmissionIntakeResultCode;
  leadId: string | null;
  existingLeadId: string | null;
  /** When mobile matches one lead and email matches another. */
  emailMatchLeadId?: string | null;
  reason: string | null;
  errorCategory: AdmissionIntakeErrorCategory | null;
  source: string | null;
  externalLeadId: string | null;
  intakeEventId: string | null;
  assignmentMode: string | null;
  assignedToUserId: string | null;
  needsReview?: boolean;
  /** True when a stored receipt outcome was returned without reprocessing. */
  replayed?: boolean;
  /** True when this outcome may be retried (automatically or by an operator). */
  retryEligible?: boolean;
  attemptNumber?: number;
  /** Privacy-safe vendor receipt code (VR-YYYY-#######) when allocated. */
  receiptCode?: string | null;
};

export type AdmissionIntegration = {
  id: string;
  institution_id: string;
  provider: AdmissionIntegrationDbProvider;
  display_name: string;
  vendor_id?: string | null;
  status: AdmissionIntegrationStatus;
  enabled: boolean;
  config: Record<string, unknown>;
  secrets_configured: boolean;
  last_success_at: string | null;
  last_failure_at: string | null;
  last_error_category: string | null;
  last_error_summary: string | null;
  received_count: number;
  created_count: number;
  duplicate_count: number;
  invalid_count: number;
  failed_count: number;
  created_at: string;
  updated_at: string;
};

export type AdmissionIntegrationIntakeEvent = {
  id: string;
  institution_id: string;
  integration_id: string | null;
  provider: string;
  external_lead_id: string | null;
  idempotency_key: string;
  result: AdmissionIntakeResultCode;
  error_category: string | null;
  error_summary: string | null;
  lead_id: string | null;
  existing_lead_id: string | null;
  form_or_campaign: string | null;
  source: string | null;
  assignment_mode: string | null;
  assigned_to_user_id: string | null;
  received_at: string;
  processed_at: string | null;
  attempt_number?: number;
  retry_of_event_id?: string | null;
  needs_review?: boolean;
  safe_retry_payload?: Record<string, unknown>;
  last_attempt_at?: string | null;
  retry_eligible?: boolean;
  receipt_ref?: AdmissionIntakeReceiptRef;
  is_test?: boolean;
  external_programme_value?: string | null;
  receipt_code?: string | null;
  vendor_id?: string | null;
  batch_id?: string | null;
  source_id?: string | null;
  original_payload?: Record<string, unknown> | null;
  normalized_payload?: Record<string, unknown> | null;
  acknowledgement_status?: string | null;
  acknowledgement_channel?: string | null;
  acknowledgement_sent_at?: string | null;
  acknowledgement_error?: string | null;
  trace_id?: string | null;
};

/** Canonical ISSM import target fields for interactive column mapping. */
export const ADMISSION_IMPORT_TARGET_FIELDS = [
  "student_name",
  "first_name",
  "last_name",
  "middle_name",
  "mobile",
  "email",
  "college_name",
  "college_degree",
  "programme_code",
  "offering_code",
  "source",
  "counsellor_email",
  "enquiry_summary",
  "ignore",
] as const;
export type AdmissionImportTargetField = (typeof ADMISSION_IMPORT_TARGET_FIELDS)[number];

export const ADMISSION_IMPORT_TARGET_FIELD_LABELS: Record<AdmissionImportTargetField, string> = {
  student_name: "Name",
  first_name: "First Name",
  last_name: "Last Name (optional)",
  middle_name: "Middle Name",
  mobile: "Mobile Number",
  email: "Email (optional)",
  college_name: "College Name (optional)",
  college_degree: "College Degree / Dept (optional)",
  programme_code: "Programme (optional)",
  offering_code: "Offering (optional)",
  source: "Lead Source (optional)",
  counsellor_email: "Counsellor Email (optional)",
  enquiry_summary: "Enquiry Summary (optional)",
  ignore: "Ignore Column",
};

/** College import: only Name + Mobile are mandatory. */
export const ADMISSION_IMPORT_REQUIRED_TARGETS = ["mobile"] as const;
/** Name is satisfied by student_name OR first_name (last name optional). */

// ---------------------------------------------------------------------------
// Communications automation
// ---------------------------------------------------------------------------

export const ADMISSION_COMMUNICATION_CHANNELS = ["WHATSAPP", "EMAIL"] as const;
export type AdmissionCommunicationChannel = (typeof ADMISSION_COMMUNICATION_CHANNELS)[number];

export const ADMISSION_COMMUNICATION_CHANNEL_LABELS: Record<AdmissionCommunicationChannel, string> = {
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
};

export const ADMISSION_COMMUNICATION_JOB_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
] as const;
export type AdmissionCommunicationJobStatus = (typeof ADMISSION_COMMUNICATION_JOB_STATUSES)[number];

export const ADMISSION_COMMUNICATION_RECIPIENT_TYPES = [
  "LEAD",
  "APPLICANT",
  "ASSIGNED_COUNSELLOR",
  "CUSTOM_EMAIL",
] as const;
export type AdmissionCommunicationRecipientType =
  (typeof ADMISSION_COMMUNICATION_RECIPIENT_TYPES)[number];

export const ADMISSION_COMMUNICATION_TRIGGER_SOURCES = [
  "AUTOMATION",
  "MANUAL",
  "REMINDER",
  "DIAGNOSTIC",
] as const;
export type AdmissionCommunicationTriggerSource =
  (typeof ADMISSION_COMMUNICATION_TRIGGER_SOURCES)[number];

export type AdmissionCommunicationTemplate = {
  id: string;
  institution_id: string;
  name: string;
  /** Stable code for system default templates (null for custom templates). */
  code?: string | null;
  channel: AdmissionCommunicationChannel;
  active: boolean;
  subject: string | null;
  body_html: string | null;
  body_text: string | null;
  whatsapp_template_name: string | null;
  whatsapp_language: string | null;
  variable_map: Record<string, string>;
  version: number;
  /** CRM product category for Template Manager filtering. */
  product_category?: string | null;
  /** Meta WhatsApp category: MARKETING | UTILITY | AUTHENTICATION. */
  meta_category?: string | null;
  /** Lifecycle status. APPROVED only after provider confirmation/sync. */
  meta_status?: string | null;
  usage_notes?: string | null;
  audience_notes?: string | null;
  primary_language?: string | null;
  meta_template_id?: string | null;
  meta_last_synced_at?: string | null;
  meta_rejection_reason?: string | null;
  created_at: string;
  updated_at: string;
};

export type AdmissionAutomationRule = {
  id: string;
  institution_id: string;
  name: string;
  event_type: string;
  enabled: boolean;
  channel: AdmissionCommunicationChannel;
  template_id: string;
  recipient_type: AdmissionCommunicationRecipientType;
  conditions: Record<string, unknown>;
  delay_seconds: number;
  created_at: string;
  updated_at: string;
};

export type AdmissionCommunicationChannelRow = {
  id: string;
  institution_id: string;
  channel: AdmissionCommunicationChannel;
  enabled: boolean;
  config: Record<string, unknown>;
  secrets_configured: boolean;
  created_at: string;
  updated_at: string;
};

export type AdmissionCommunicationJob = {
  id: string;
  institution_id: string;
  domain_event_id: string | null;
  rule_id: string | null;
  /** Null for WhatsApp session replies (body/media in variable_overrides). */
  template_id: string | null;
  channel: AdmissionCommunicationChannel;
  status: AdmissionCommunicationJobStatus;
  recipient_type: AdmissionCommunicationRecipientType;
  recipient_key: string;
  recipient_address_redacted: string | null;
  lead_id: string | null;
  application_id: string | null;
  idempotency_key: string;
  attempt_count: number;
  retry_attempt_base: number;
  /** Null = worker global default (6). Diagnostic QA jobs use 1. */
  max_attempts: number | null;
  claim_token: string | null;
  next_attempt_at: string | null;
  provider_message_id: string | null;
  last_error_category: string | null;
  last_error_message: string | null;
  scheduled_for: string;
  trigger_source: AdmissionCommunicationTriggerSource;
  /** Server actor for a manual job. Null on automation and jobs queued before grants. */
  created_by_user_id?: string | null;
  /** Student-record stage captured when a manual email was queued. */
  manual_stage?: string | null;
  /** Staff-authored subject for MANUAL custom sends (migration 20261111220000). */
  custom_subject?: string | null;
  custom_body_text?: string | null;
  custom_body_html?: string | null;
  origin?: "AUTOMATIC" | "MANUAL" | null;
  message_class?: "TRANSACTIONAL" | "PROMOTIONAL" | null;
  cc_addresses_redacted?: string[] | null;
  bcc_addresses_redacted?: string[] | null;
  variable_overrides: Record<string, string>;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
  updated_at: string;
};
