import {
  ACADEMIC_ASSESSMENT_ACTION_ROLES,
  academicAssessmentActionAllowedForRole,
} from "@/lib/academic/assessment-lifecycle";
import type {
  AcademicAssessmentAction,
  AcademicAssessmentActorRole,
} from "@/types/academic-assessments";

/**
 * Final Assessment permission matrix (Phase F).
 * Derived labels and reports never invent stored statuses or Marks.
 */
export type AssessmentPermissionCapability =
  | "LIST"
  | "VIEW"
  | "CREATE"
  | "EDIT_DRAFT"
  | "SCHEDULE"
  | "RESCHEDULE"
  | "COMPLETE"
  | "CANCEL"
  | "DELETE"
  | "REPORTS"
  | "EXPORT_CSV";

export type AssessmentPermissionScope =
  | "INSTITUTION"
  | "COORDINATOR"
  | "FACULTY_ASSIGNMENT"
  | "STUDENT_ENROLMENT"
  | "NONE";

export type AssessmentRolePermission = {
  role: AcademicAssessmentActorRole | "STUDENT";
  list: boolean;
  view: boolean;
  create: boolean;
  editDraft: boolean;
  schedule: boolean;
  reschedule: boolean;
  complete: boolean;
  cancel: boolean;
  delete: false;
  reports: boolean;
  exportCsv: boolean;
  scope: AssessmentPermissionScope;
};

export const ASSESSMENT_SECURITY_MATRIX: readonly AssessmentRolePermission[] = [
  {
    role: "ACADEMIC_ADMIN",
    list: true,
    view: true,
    create: true,
    editDraft: true,
    schedule: true,
    reschedule: true,
    complete: true,
    cancel: true,
    delete: false,
    reports: true,
    exportCsv: true,
    scope: "INSTITUTION",
  },
  {
    role: "FACULTY_COORDINATOR",
    list: true,
    view: true,
    create: true,
    editDraft: true,
    schedule: true,
    reschedule: true,
    complete: true,
    cancel: true,
    delete: false,
    reports: true,
    exportCsv: true,
    scope: "COORDINATOR",
  },
  {
    role: "FACULTY",
    list: true,
    view: true,
    create: true,
    editDraft: true,
    schedule: true,
    reschedule: true,
    complete: true,
    cancel: false,
    delete: false,
    reports: true,
    exportCsv: false,
    scope: "FACULTY_ASSIGNMENT",
  },
  {
    role: "STUDENT",
    list: true,
    view: true,
    create: false,
    editDraft: false,
    schedule: false,
    reschedule: false,
    complete: false,
    cancel: false,
    delete: false,
    reports: false,
    exportCsv: false,
    scope: "STUDENT_ENROLMENT",
  },
] as const;

const BY_ROLE = Object.fromEntries(
  ASSESSMENT_SECURITY_MATRIX.map((row) => [row.role, row]),
) as Record<AssessmentRolePermission["role"], AssessmentRolePermission>;

export function assessmentPermissionsFor(role: AssessmentRolePermission["role"]) {
  return BY_ROLE[role];
}

export function canAssessmentCapability(
  role: AssessmentRolePermission["role"],
  capability: AssessmentPermissionCapability,
) {
  const row = BY_ROLE[role];
  switch (capability) {
    case "LIST":
      return row.list;
    case "VIEW":
      return row.view;
    case "CREATE":
      return row.create;
    case "EDIT_DRAFT":
      return row.editDraft;
    case "SCHEDULE":
      return row.schedule;
    case "RESCHEDULE":
      return row.reschedule;
    case "COMPLETE":
      return row.complete;
    case "CANCEL":
      return row.cancel;
    case "DELETE":
      return row.delete;
    case "REPORTS":
      return row.reports;
    case "EXPORT_CSV":
      return row.exportCsv;
  }
}

/** Lifecycle action matrix must agree with the security matrix for staff roles. */
export function assessmentMatrixAgreesWithLifecycle(
  role: AcademicAssessmentActorRole,
  action: AcademicAssessmentAction,
) {
  const allowed = academicAssessmentActionAllowedForRole(action, role);
  const matrix = BY_ROLE[role];
  switch (action) {
    case "CREATE":
      return allowed === matrix.create;
    case "UPDATE_DRAFT":
      return allowed === matrix.editDraft;
    case "SCHEDULE":
      return allowed === matrix.schedule;
    case "RESCHEDULE":
      return allowed === matrix.reschedule;
    case "COMPLETE":
      return allowed === matrix.complete;
    case "CANCEL":
      return allowed === matrix.cancel;
  }
}

/** Every lifecycle action role list is exactly the roles that grant the matching capability. */
export function lifecycleRolesMatchSecurityMatrix() {
  const actions: AcademicAssessmentAction[] = [
    "CREATE",
    "UPDATE_DRAFT",
    "SCHEDULE",
    "RESCHEDULE",
    "COMPLETE",
    "CANCEL",
  ];
  return actions.every((action) =>
    (["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"] as const).every((role) =>
      assessmentMatrixAgreesWithLifecycle(role, action),
    ),
  );
}

export function assessmentActionRolesSnapshot() {
  return { ...ACADEMIC_ASSESSMENT_ACTION_ROLES };
}
