/**
 * Phase 3 centralized Trash registry (client-safe).
 *
 * Classification is evidence-based from production schema discovery:
 * - Only ADMISSIONS_LEAD has soft-delete + archive + restore today.
 * - Academics archive / Placements cancel are not trash-recovery lifecycles.
 * - Students, enrolments, marks, and fees have no soft-delete columns.
 */

export const TRASH_MODULES = [
  "ADMISSIONS",
  "ACADEMICS",
  "PLACEMENTS",
  "ADMINISTRATION",
  "DOCUMENTS",
] as const;

export type TrashModule = (typeof TRASH_MODULES)[number];

export const TRASH_ENTITY_TYPES = ["ADMISSIONS_LEAD"] as const;

export type TrashEntityType = (typeof TRASH_ENTITY_TYPES)[number];

export const TRASH_COVERAGE_STATUSES = [
  "RECOVERABLE",
  "READ_ONLY_GOVERNANCE",
  "PROTECTED",
  "UNSUPPORTED",
] as const;

export type TrashCoverageStatus = (typeof TRASH_COVERAGE_STATUSES)[number];

export type TrashCoverageEntry = {
  module: TrashModule;
  entityType: string;
  label: string;
  status: TrashCoverageStatus;
  restoreImplemented: boolean;
  campusSupported: boolean;
  evidence: string;
};

/** Allowlisted recoverable entity types. Client cannot invent others. */
export const RECOVERABLE_TRASH_ENTITY_TYPES: readonly TrashEntityType[] = ["ADMISSIONS_LEAD"];

export const TRASH_COVERAGE_CATALOG: readonly TrashCoverageEntry[] = [
  {
    module: "ADMISSIONS",
    entityType: "ADMISSIONS_LEAD",
    label: "Admissions leads",
    status: "RECOVERABLE",
    restoreImplemented: true,
    campusSupported: false,
    evidence:
      "admission_leads.deleted_at/deleted_by, admission_deleted_leads archive, Phase 1 restore RPCs.",
  },
  {
    module: "ADMISSIONS",
    entityType: "DELETION_REQUEST",
    label: "Deletion requests",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence:
      "data_protection_deletion_requests is governance-only; approval must not purge or restore leads.",
  },
  {
    module: "ADMINISTRATION",
    entityType: "RETENTION_POLICY",
    label: "Retention policies",
    status: "READ_ONLY_GOVERNANCE",
    restoreImplemented: false,
    campusSupported: false,
    evidence:
      "Phase 5A data_protection_retention_policies — governance metadata only; never purges records.",
  },
  {
    module: "ADMINISTRATION",
    entityType: "LEGAL_HOLD",
    label: "Legal holds",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence:
      "Phase 5A data_protection_legal_holds — active holds block deletion eligibility; no purge.",
  },
  {
    module: "ADMISSIONS",
    entityType: "ADMISSION_CONFIRMATION",
    label: "Admission confirmations",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "cancelled_at lifecycle cancel, not soft-delete trash.",
  },
  {
    module: "ACADEMICS",
    entityType: "ACADEMIC_DOCUMENT",
    label: "Academic documents",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "archived_at archive RPC only; no restore; FKs to student/faculty profiles.",
  },
  {
    module: "ACADEMICS",
    entityType: "ACADEMIC_ANNOUNCEMENT",
    label: "Academic announcements",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "archived_at archive RPC only; no restore path.",
  },
  {
    module: "ACADEMICS",
    entityType: "ACADEMIC_MASTER",
    label: "Academic masters",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "status ACTIVE/ARCHIVED only; no soft-delete columns or trash archive.",
  },
  {
    module: "ACADEMICS",
    entityType: "STUDENT_PROFILE",
    label: "Student profiles",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "No soft-delete columns; protected student relationships.",
  },
  {
    module: "ACADEMICS",
    entityType: "ENROLMENT",
    label: "Academic enrolments",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "No soft-delete columns; protected academic lifecycle.",
  },
  {
    module: "ACADEMICS",
    entityType: "MARKS",
    label: "Marks and results",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "No soft-delete trash path; requires domain correction workflows.",
  },
  {
    module: "PLACEMENTS",
    entityType: "PLACEMENT_DRIVE",
    label: "Placement drives",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "cancelled_at lifecycle cancel only; no soft-delete archive.",
  },
  {
    module: "PLACEMENTS",
    entityType: "INTERVIEW_SESSION",
    label: "Interview sessions",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "cancelled_at lifecycle cancel only; no restore trash path.",
  },
  {
    module: "ADMINISTRATION",
    entityType: "FEES",
    label: "Fees and receipts",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "No soft-delete trash columns; financial records are protected.",
  },
  {
    module: "DOCUMENTS",
    entityType: "ADMISSIONS_APPLICATION_DOCUMENT",
    label: "Admissions documents (category OTHER)",
    status: "RECOVERABLE",
    restoreImplemented: true,
    campusSupported: false,
    evidence:
      "Phase 4 quarantine for OTHER-category documents in UPLOADED/REJECTED status only; recovered from Document Recovery, not the lead Trash list. Original Storage object is never removed.",
  },
  {
    module: "DOCUMENTS",
    entityType: "ADMISSIONS_APPLICATION_DOCUMENT_PROTECTED",
    label: "Admissions documents (other categories / verified)",
    status: "PROTECTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence:
      "Identity, academic, and verified documents are evidence records and cannot be quarantined in Phase 4.",
  },
  {
    module: "DOCUMENTS",
    entityType: "STORAGE_OBJECT",
    label: "Other storage documents",
    status: "UNSUPPORTED",
    restoreImplemented: false,
    campusSupported: false,
    evidence: "Document recovery covers Admissions OTHER documents only; other buckets are out of scope.",
  },
] as const;

export type CentralizedTrashItem = {
  entityType: TrashEntityType;
  module: TrashModule;
  recordId: string;
  reference: string;
  displayName: string;
  institutionId: string;
  institutionName: string;
  campusId: string | null;
  campusName: string | null;
  campusSupported: boolean;
  deletedAt: string;
  deletedBy: string | null;
  deletedByName: string | null;
  deletionReason: string | null;
  recoveryStatus: string;
  source: string | null;
  /** Phase 5C soft indicator — never confidential hold reason text. */
  governanceSoftStatus?: string | null;
  governanceSoftLabel?: string | null;
};

export type CentralizedTrashModuleFilter = "ALL" | "ADMISSIONS";

export type CentralizedTrashSummary = {
  totalDeleted: number;
  eligible: number;
  recentlyDeleted: number;
  restored: number;
  conflicts: number;
};

export type CentralizedTrashFilterOption = {
  id: string;
  name: string;
};

export type CentralizedTrashListPayload = {
  code: "OK" | "NOT_AUTHORIZED";
  summary: CentralizedTrashSummary;
  total: number;
  limit: number;
  offset: number;
  institutions: CentralizedTrashFilterOption[];
  deletedBy: CentralizedTrashFilterOption[];
  campusSupported: false;
  moduleFilter: CentralizedTrashModuleFilter;
  supportedModules: CentralizedTrashModuleFilter[];
  coverageNote: string;
};

export function isTrashEntityType(value: string): value is TrashEntityType {
  return (TRASH_ENTITY_TYPES as readonly string[]).includes(value);
}

export function isRecoverableTrashEntityType(value: string): value is TrashEntityType {
  return (RECOVERABLE_TRASH_ENTITY_TYPES as readonly string[]).includes(value);
}

export function isCentralizedTrashModuleFilter(
  value: string,
): value is CentralizedTrashModuleFilter {
  return value === "ALL" || value === "ADMISSIONS";
}

export function recoverableCoverageEntries() {
  return TRASH_COVERAGE_CATALOG.filter((row) => row.status === "RECOVERABLE");
}

export function informationalCoverageEntries() {
  return TRASH_COVERAGE_CATALOG.filter((row) => row.status !== "RECOVERABLE");
}

export function trashModuleLabel(module: TrashModule | CentralizedTrashModuleFilter) {
  switch (module) {
    case "ALL":
      return "All supported";
    case "ADMISSIONS":
      return "Admissions";
    case "ACADEMICS":
      return "Academics";
    case "PLACEMENTS":
      return "Placements";
    case "ADMINISTRATION":
      return "Administration";
    case "DOCUMENTS":
      return "Documents";
    default:
      return module;
  }
}

export function trashEntityTypeLabel(entityType: string) {
  const match = TRASH_COVERAGE_CATALOG.find((row) => row.entityType === entityType);
  return match?.label ?? entityType;
}

export function trashCoverageStatusLabel(status: TrashCoverageStatus) {
  switch (status) {
    case "RECOVERABLE":
      return "Recoverable";
    case "READ_ONLY_GOVERNANCE":
      return "Read-only governance";
    case "PROTECTED":
      return "Protected";
    case "UNSUPPORTED":
      return "Not supported yet";
    default:
      return status;
  }
}
