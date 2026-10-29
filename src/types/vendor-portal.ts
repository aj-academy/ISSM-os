/** Vendor Portal domain types — Admissions only. No Academics/Placements. */

export const VENDOR_PORTAL_SAFE_STATUSES = [
  "SUBMITTED",
  "ACCEPTED",
  "UNDER_REVIEW",
  "CONTACTED",
  "QUALIFIED",
  "APPLICATION_STARTED",
  "APPLICATION_SUBMITTED",
  "SELECTED",
  "ADMITTED",
  "NOT_PROCEEDED",
  "DUPLICATE",
  "CLOSED",
] as const;

export type VendorPortalSafeStatus = (typeof VENDOR_PORTAL_SAFE_STATUSES)[number];

export const VENDOR_PORTAL_SAFE_STATUS_LABELS: Record<VendorPortalSafeStatus, string> = {
  SUBMITTED: "Submitted",
  ACCEPTED: "Accepted",
  UNDER_REVIEW: "Under Review",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  APPLICATION_STARTED: "Application Started",
  APPLICATION_SUBMITTED: "Application Submitted",
  SELECTED: "Selected",
  ADMITTED: "Admitted",
  NOT_PROCEEDED: "Not Proceeded",
  DUPLICATE: "Duplicate",
  CLOSED: "Closed",
};

export const VENDOR_SUBMIT_OUTCOMES = [
  "SUBMITTED",
  "ACCEPTED",
  "DUPLICATE",
  "NEEDS_REVIEW",
  "REJECTED",
] as const;

export type VendorSubmitOutcome = (typeof VENDOR_SUBMIT_OUTCOMES)[number];

export const VENDOR_MEMBERSHIP_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type VendorMembershipStatus = (typeof VENDOR_MEMBERSHIP_STATUSES)[number];

export const VENDOR_MASTER_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type VendorMasterStatus = (typeof VENDOR_MASTER_STATUSES)[number];

export const VENDOR_PORTAL_DATE_PRESETS = [
  "TODAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "CUSTOM",
  "ALL_TIME",
] as const;

export type VendorPortalDatePreset = (typeof VENDOR_PORTAL_DATE_PRESETS)[number];

export const VENDOR_INVITE_STATUSES = [
  "NOT_SENT",
  "SENDING",
  "SENT",
  "FAILED",
  "ACCEPTED",
] as const;
export type VendorInviteStatus = (typeof VENDOR_INVITE_STATUSES)[number];

export const VENDOR_PORTAL_LOGIN_STATUSES = [
  "NOT_CREATED",
  "ACTIVE",
  "SUSPENDED",
] as const;
export type VendorPortalLoginStatus = (typeof VENDOR_PORTAL_LOGIN_STATUSES)[number];

export type AdmissionVendor = {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  contact_email: string | null;
  company_name: string | null;
  website: string | null;
  primary_contact_name: string | null;
  mobile: string | null;
  mobile_canonical: string | null;
  notes: string | null;
  config: Record<string, unknown>;
  status: VendorMasterStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AdmissionVendorMembership = {
  id: string;
  institution_id: string;
  vendor_id: string;
  user_id: string;
  status: VendorMembershipStatus;
  invite_email: string | null;
  invite_status: VendorInviteStatus;
  invite_requested_at: string | null;
  invite_requested_by: string | null;
  last_invite_attempt_at: string | null;
  last_invite_error: string | null;
  invite_accepted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type VendorDirectoryRow = AdmissionVendor & {
  portalLoginStatus: VendorPortalLoginStatus;
  inviteStatus: VendorInviteStatus;
  lastInviteAttemptAt: string | null;
  lastInviteError: string | null;
  membershipId: string | null;
  loginEmail: string | null;
  volumes: { total: number; duplicates: number; confirmed: number };
};

/** Vendor UI milestone — intentionally tiny (no funnel stages). */
export const VENDOR_FACING_MILESTONES = [
  "LEAD_SUBMITTED",
  "ADMISSION_CONFIRMED",
  "DUPLICATE",
] as const;
export type VendorFacingMilestone = (typeof VENDOR_FACING_MILESTONES)[number];

export type VendorPortalKpis = {
  totalLeads: number;
  duplicates: number;
  admissionsConfirmed: number;
  leadsThisMonth: number;
  /** @deprecated kept for internal reports compatibility */
  accepted: number;
  needsReview: number;
  contacted: number;
  qualified: number;
  applications: number;
  admissions: number;
  leadToApplicationPct: number;
  leadToAdmissionPct: number;
};

export type VendorPortalLeadListItem = {
  id: string;
  receiptCode: string | null;
  candidateName: string;
  vendorReference: string | null;
  submittedAt: string;
  programmeLabel: string | null;
  vendorStatus: VendorPortalSafeStatus;
  applicationStatus: string | null;
  admissionStatus: string | null;
  updatedAt: string;
  maskedMobile?: string | null;
  errorCategory?: string | null;
  errorSummary?: string | null;
  submissionMethod?: "SINGLE" | "BULK";
};

export type VendorPortalLeadDetail = VendorPortalLeadListItem & {
  maskedMobile: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  acknowledgementStatus: string | null;
  processingStatus: string | null;
  timeline: Array<{ at: string; label: string; status: VendorPortalSafeStatus | null }>;
};

export const VENDOR_PORTAL_AUDIT_ACTIONS = [
  "VENDOR_CREATED",
  "VENDOR_UPDATED",
  "VENDOR_ACTIVATED",
  "VENDOR_SUSPENDED",
  "VENDOR_DEACTIVATED",
  "VENDOR_USER_INVITED",
  "VENDOR_USER_SUSPENDED",
  "VENDOR_USER_REACTIVATED",
  "VENDOR_USER_RESET_ACCESS",
  "VENDOR_LEAD_SUBMITTED",
  "VENDOR_BULK_IMPORT_SUBMITTED",
] as const;

export type VendorPortalAuditAction = (typeof VENDOR_PORTAL_AUDIT_ACTIONS)[number];
