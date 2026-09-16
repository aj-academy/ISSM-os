export const ADMISSIONS_STAFF_ROLES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
  "APPLICATION_REVIEWER",
  "SELECTION_COORDINATOR",
  "PANEL_MEMBER",
  "FINANCE_OFFICER",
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
  PANEL_MEMBER: "Panel Member",
  FINANCE_OFFICER: "Finance Officer",
  MARKETING_USER: "Marketing User",
  VENDOR_USER: "Vendor User",
  ADMISSIONS_AUDITOR: "Admissions Auditor",
};

export const ADMISSIONS_MEMBERSHIP_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type AdmissionsMembershipStatus = (typeof ADMISSIONS_MEMBERSHIP_STATUSES)[number];

export const ADMISSIONS_MEMBERSHIP_STATUS_LABELS: Record<AdmissionsMembershipStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  SUSPENDED: "Suspended",
};

export const ADMISSIONS_STAFF_AUDIT_ACTIONS = [
  "ADMISSIONS_STAFF_ASSIGNED",
  "ADMISSIONS_STAFF_ROLE_CHANGED",
  "ADMISSIONS_STAFF_STATUS_CHANGED",
  "ADMISSIONS_MODULE_ACCESS_GRANTED",
  "ADMISSIONS_MODULE_ACCESS_REVOKED",
] as const;
export type AdmissionsStaffAuditAction = (typeof ADMISSIONS_STAFF_AUDIT_ACTIONS)[number];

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
};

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
