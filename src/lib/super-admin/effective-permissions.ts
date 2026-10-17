/**
 * Declarative effective-permission map for Super Admin Roles & Permissions.
 *
 * Authoritative enforcement remains in server guards, module membership,
 * campus grants, assignment helpers, and RLS. This catalogue is READ-ONLY
 * documentation of those rules for management UX + drift tests.
 */

export type PermissionScopeValue =
  | "FULL"
  | "CAMPUS"
  | "ASSIGNED"
  | "SELF"
  | "VIEW_ONLY"
  | "NONE";

export type AuthSourceKind =
  | "DATABASE_ROLE"
  | "MODULE_MEMBERSHIP"
  | "CAMPUS_GRANT"
  | "RLS"
  | "SERVER_GUARD"
  | "RPC"
  | "ASSIGNMENT_SCOPE"
  | "SELF_ONLY"
  | "OTHER";

export type MatrixRoleCode =
  | "GLOBAL_SUPER_ADMIN"
  | "MODULE_ADMIN"
  | "FACULTY_COORDINATOR"
  | "FACULTY"
  | "STUDENT"
  | "PLACEMENT_COORDINATOR"
  | "ADMISSIONS_ADMIN"
  | "COUNSELLOR";

export type CapabilityArea = "Platform" | "Admissions" | "Academics" | "Placements";

export type EffectiveCapability = {
  key: string;
  label: string;
  area: CapabilityArea;
  description: string;
  authSource: AuthSourceKind;
  /** Role code → scope when that role may perform the capability. */
  byRole: Partial<Record<MatrixRoleCode, PermissionScopeValue>>;
};

export const PERMISSION_SCOPE_LABELS: Record<PermissionScopeValue, string> = {
  FULL: "Full",
  CAMPUS: "Campus",
  ASSIGNED: "Assigned",
  SELF: "Self",
  VIEW_ONLY: "View only",
  NONE: "None",
};

export const PERMISSION_SCOPE_HELP: Record<PermissionScopeValue, string> = {
  FULL: "Institution-wide or platform authority.",
  CAMPUS: "Limited to the actor’s assigned campus.",
  ASSIGNED: "Limited to programme, section, or faculty assignment scope.",
  SELF: "Own profile or records only.",
  VIEW_ONLY: "Can see information but not change it.",
  NONE: "No access for this role.",
};

export const AUTH_SOURCE_LABELS: Record<AuthSourceKind, string> = {
  DATABASE_ROLE: "Database role",
  MODULE_MEMBERSHIP: "Module membership",
  CAMPUS_GRANT: "Campus grant",
  RLS: "Row-level security",
  SERVER_GUARD: "Server guard",
  RPC: "RPC authorization",
  ASSIGNMENT_SCOPE: "Assignment scope",
  SELF_ONLY: "Self-only access",
  OTHER: "Other",
};

export const MATRIX_ROLE_COLUMNS: Array<{ code: MatrixRoleCode; label: string }> = [
  { code: "GLOBAL_SUPER_ADMIN", label: "Global Super Admin" },
  { code: "MODULE_ADMIN", label: "Module Admin" },
  { code: "FACULTY_COORDINATOR", label: "Coordinator" },
  { code: "FACULTY", label: "Faculty" },
  { code: "STUDENT", label: "Student" },
  { code: "PLACEMENT_COORDINATOR", label: "Placement Coordinator" },
  { code: "ADMISSIONS_ADMIN", label: "Admissions Admin" },
  { code: "COUNSELLOR", label: "Counsellor" },
];

/**
 * Capabilities proven by implemented Super Admin / module authorization.
 * Keep this list aligned with requireGlobalSuperAdmin, module guards,
 * admissions role helpers, placement operators, and academic access helpers.
 */
export const EFFECTIVE_CAPABILITIES: readonly EffectiveCapability[] = [
  {
    key: "platform.users.view",
    label: "View users",
    area: "Platform",
    description: "Browse the Super Admin user directory.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "platform.users.manage",
    label: "Manage users",
    area: "Platform",
    description: "Invite users, change status, and manage platform profiles.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "platform.module_access.assign",
    label: "Assign module access",
    area: "Platform",
    description: "Grant or revoke product module access on a user.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "platform.module_admins.manage",
    label: "Manage module admins",
    area: "Platform",
    description: "Assign Module Admin roles with campus grants.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "platform.audit.view",
    label: "View audit trail",
    area: "Platform",
    description: "Review platform governance audit events.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "platform.campuses.view",
    label: "View campus settings",
    area: "Platform",
    description: "Review campus master records used for operational scoping.",
    authSource: "SERVER_GUARD",
    byRole: { GLOBAL_SUPER_ADMIN: "FULL" },
  },
  {
    key: "admissions.workspace.access",
    label: "Access Admissions module",
    area: "Admissions",
    description: "Open the Admissions shell with an active staff membership or Module Admin grant.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      ADMISSIONS_ADMIN: "CAMPUS",
      COUNSELLOR: "CAMPUS",
    },
  },
  {
    key: "admissions.leads.manage",
    label: "Manage leads",
    area: "Admissions",
    description: "Create and update enquiry / lead CRM records.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      ADMISSIONS_ADMIN: "CAMPUS",
      COUNSELLOR: "CAMPUS",
    },
  },
  {
    key: "admissions.applications.manage",
    label: "Manage applications",
    area: "Admissions",
    description: "Work application pipeline records for the admissions campus context.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      ADMISSIONS_ADMIN: "CAMPUS",
    },
  },
  {
    key: "admissions.view",
    label: "View admissions records",
    area: "Admissions",
    description: "Read admissions operational data available to the membership.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      ADMISSIONS_ADMIN: "CAMPUS",
      COUNSELLOR: "VIEW_ONLY",
    },
  },
  {
    key: "academics.students.view",
    label: "View students",
    area: "Academics",
    description: "Browse enrolled student profiles in academic operations.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
      FACULTY: "ASSIGNED",
    },
  },
  {
    key: "academics.setup.manage",
    label: "Manage academic setup",
    area: "Academics",
    description: "Maintain batches, sections, and campus academic structure.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
    },
  },
  {
    key: "academics.faculty.view",
    label: "View faculty",
    area: "Academics",
    description: "Browse faculty directory within academic access rules.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
    },
  },
  {
    key: "academics.faculty.manage",
    label: "Manage faculty",
    area: "Academics",
    description: "Administer faculty profiles and academic staff setup.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
    },
  },
  {
    key: "academics.attendance.view",
    label: "View attendance",
    area: "Academics",
    description: "Review attendance sessions for accessible sections.",
    authSource: "ASSIGNMENT_SCOPE",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
      FACULTY: "ASSIGNED",
    },
  },
  {
    key: "academics.attendance.submit",
    label: "Submit attendance",
    area: "Academics",
    description: "Mark and submit attendance for assigned sessions.",
    authSource: "ASSIGNMENT_SCOPE",
    byRole: {
      FACULTY: "ASSIGNED",
      FACULTY_COORDINATOR: "ASSIGNED",
      MODULE_ADMIN: "CAMPUS",
    },
  },
  {
    key: "academics.assessments.view",
    label: "View assessments",
    area: "Academics",
    description: "Open assessment records in scope.",
    authSource: "ASSIGNMENT_SCOPE",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
      FACULTY: "ASSIGNED",
      STUDENT: "SELF",
    },
  },
  {
    key: "academics.assessments.manage",
    label: "Manage assessments",
    area: "Academics",
    description: "Create and configure assessments for assigned sections.",
    authSource: "ASSIGNMENT_SCOPE",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
      FACULTY: "ASSIGNED",
    },
  },
  {
    key: "academics.marks.enter",
    label: "Enter marks",
    area: "Academics",
    description: "Capture assessment marks within assignment or admin campus scope.",
    authSource: "ASSIGNMENT_SCOPE",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
      FACULTY: "ASSIGNED",
    },
  },
  {
    key: "academics.marks.publish",
    label: "Publish marks",
    area: "Academics",
    description: "Publish results according to academic marks workflow rules.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      FACULTY_COORDINATOR: "ASSIGNED",
    },
  },
  {
    key: "academics.student.self",
    label: "Student self-service",
    area: "Academics",
    description: "View own timetable, attendance, assessments, and results.",
    authSource: "SELF_ONLY",
    byRole: {
      STUDENT: "SELF",
    },
  },
  {
    key: "placements.candidates.view",
    label: "View placement candidates",
    area: "Placements",
    description: "Browse campus-scoped placement registrations.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      PLACEMENT_COORDINATOR: "CAMPUS",
    },
  },
  {
    key: "placements.drives.manage",
    label: "Manage placement drives",
    area: "Placements",
    description: "Operate placement drives within the Placements module.",
    authSource: "SERVER_GUARD",
    byRole: {
      MODULE_ADMIN: "CAMPUS",
      PLACEMENT_COORDINATOR: "CAMPUS",
    },
  },
  {
    key: "placements.offers.view",
    label: "View offers",
    area: "Placements",
    description: "Review placement offers for the operational campus.",
    authSource: "MODULE_MEMBERSHIP",
    byRole: {
      GLOBAL_SUPER_ADMIN: "FULL",
      MODULE_ADMIN: "CAMPUS",
      PLACEMENT_COORDINATOR: "CAMPUS",
      STUDENT: "SELF",
    },
  },
] as const;

export function scopeForRole(
  capability: EffectiveCapability,
  roleCode: string,
): PermissionScopeValue {
  const value = capability.byRole[roleCode as MatrixRoleCode];
  return value ?? "NONE";
}
