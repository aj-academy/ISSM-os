/**
 * Student Document Compliance (E4) — requirements, submissions, review events.
 * Personal file repository remains in `academic-documents` / `AcademicDocument*`.
 */

import {
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_BUCKET,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
  type AcademicDocumentAccessRole,
  type AcademicDocumentAllowedMime,
} from "@/types/academic-documents";

export {
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_BUCKET,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
};
export type { AcademicDocumentAccessRole, AcademicDocumentAllowedMime };

/** Student-only categories for compliance requirements. */
export const ACADEMIC_COMPLIANCE_CATEGORIES = [
  "STUDENT_CERTIFICATE",
  "STUDENT_ACADEMIC_RECORD",
  "STUDENT_SUPPORTING_FILE",
  "STUDENT_INSTITUTIONAL",
] as const;
export type AcademicComplianceCategory = (typeof ACADEMIC_COMPLIANCE_CATEGORIES)[number];

export const ACADEMIC_COMPLIANCE_CATEGORY_LABELS: Record<AcademicComplianceCategory, string> = {
  STUDENT_CERTIFICATE: "Academic certificate",
  STUDENT_ACADEMIC_RECORD: "Academic record",
  STUDENT_SUPPORTING_FILE: "Assignment / project supporting file",
  STUDENT_INSTITUTIONAL: "Institutional academic document",
};

export const ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS = ["REQUIRED", "OPTIONAL"] as const;
export type AcademicComplianceRequirementLevel =
  (typeof ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS)[number];

export const ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS: Record<
  AcademicComplianceRequirementLevel,
  string
> = {
  REQUIRED: "Required",
  OPTIONAL: "Optional",
};

export const ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type AcademicComplianceRequirementStatus =
  (typeof ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES)[number];

export const ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS: Record<
  AcademicComplianceRequirementStatus,
  string
> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export const ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES = [
  "UPLOADED",
  "UNDER_REVIEW",
  "VERIFIED",
  "REJECTED",
  "CORRECTION_REQUIRED",
] as const;
export type AcademicComplianceSubmissionStatus =
  (typeof ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES)[number];

export const ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS: Record<
  AcademicComplianceSubmissionStatus,
  string
> = {
  UPLOADED: "Uploaded",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  REJECTED: "Rejected — resubmission required",
  CORRECTION_REQUIRED: "Correction required",
};

/** Allowed review transitions (new versions start at UPLOADED). */
export const ACADEMIC_COMPLIANCE_SUBMISSION_TRANSITIONS: Record<
  AcademicComplianceSubmissionStatus,
  AcademicComplianceSubmissionStatus[]
> = {
  UPLOADED: ["UNDER_REVIEW", "VERIFIED", "REJECTED", "CORRECTION_REQUIRED"],
  UNDER_REVIEW: ["VERIFIED", "REJECTED", "CORRECTION_REQUIRED"],
  VERIFIED: [],
  REJECTED: [],
  CORRECTION_REQUIRED: [],
};

export const ACADEMIC_COMPLIANCE_REASON_REQUIRED_STATUSES = [
  "REJECTED",
  "CORRECTION_REQUIRED",
] as const;

/** Computed checklist item status for students. */
export const ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES = [
  "MISSING",
  "PENDING",
  "VERIFIED",
  "REJECTED",
  "CORRECTION_REQUIRED",
  "OVERDUE",
] as const;
export type AcademicComplianceChecklistStatus =
  (typeof ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES)[number];

export const ACADEMIC_COMPLIANCE_CHECKLIST_STATUS_LABELS: Record<
  AcademicComplianceChecklistStatus,
  string
> = {
  MISSING: "Missing",
  PENDING: "Pending Review",
  VERIFIED: "Verified",
  REJECTED: "Rejected – Resubmission Required",
  CORRECTION_REQUIRED: "Correction Required",
  OVERDUE: "Overdue",
};

export const ACADEMIC_COMPLIANCE_HUB_TABS = [
  "repository",
  "requirements",
  "tracker",
  "queue",
] as const;
export type AcademicComplianceHubTab = (typeof ACADEMIC_COMPLIANCE_HUB_TABS)[number];

export const ACADEMIC_COMPLIANCE_STUDENT_TABS = ["checklist", "repository"] as const;
export type AcademicComplianceStudentTab = (typeof ACADEMIC_COMPLIANCE_STUDENT_TABS)[number];

export type AcademicDocumentRequirement = {
  id: string;
  institutionId: string;
  title: string;
  description: string | null;
  category: AcademicComplianceCategory;
  requirementLevel: AcademicComplianceRequirementLevel;
  campusId: string | null;
  programmeId: string | null;
  academicYearId: string | null;
  batchId: string | null;
  semesterId: string | null;
  sectionId: string | null;
  studentProfileId: string | null;
  dueAt: string | null;
  allowedMimeTypes: AcademicDocumentAllowedMime[];
  maxFileSizeBytes: number;
  status: AcademicComplianceRequirementStatus;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string | null;
  deactivatedAt: string | null;
  deactivatedBy: string | null;
};

export type AcademicDocumentSubmission = {
  id: string;
  institutionId: string;
  requirementId: string;
  studentProfileId: string;
  version: number;
  isCurrent: boolean;
  status: AcademicComplianceSubmissionStatus;
  storagePath: string;
  originalFileName: string;
  mimeType: AcademicDocumentAllowedMime;
  fileSizeBytes: number;
  reviewReason: string | null;
  uploadedBy: string;
  uploadedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AcademicDocumentReviewEvent = {
  id: string;
  institutionId: string;
  submissionId: string;
  fromStatus: AcademicComplianceSubmissionStatus | null;
  toStatus: AcademicComplianceSubmissionStatus;
  reason: string | null;
  actorUserId: string;
  actorRole: string | null;
  createdAt: string;
};

export type AcademicComplianceRequirementUpsertInput = {
  id?: string | null;
  title: string;
  description?: string | null;
  category: AcademicComplianceCategory;
  requirementLevel: AcademicComplianceRequirementLevel;
  campusId?: string | null;
  programmeId?: string | null;
  academicYearId?: string | null;
  batchId?: string | null;
  semesterId?: string | null;
  sectionId?: string | null;
  studentProfileId?: string | null;
  dueAt?: string | null;
  allowedMimeTypes?: AcademicDocumentAllowedMime[];
  maxFileSizeBytes?: number;
  displayOrder?: number;
};

export type AcademicComplianceSubmissionUploadInput = {
  requirementId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
};

export type AcademicComplianceTransitionInput = {
  submissionId: string;
  toStatus: AcademicComplianceSubmissionStatus;
  reason?: string | null;
  expectedVersion: number;
};

export type AcademicComplianceTrackerRow = {
  requirementId: string;
  requirementTitle: string;
  requirementLevel: AcademicComplianceRequirementLevel;
  category: AcademicComplianceCategory;
  dueAt: string | null;
  studentProfileId: string;
  studentName: string;
  registerNumber: string | null;
  programmeLabel: string | null;
  sectionLabel: string | null;
  campusLabel: string | null;
  submissionId: string | null;
  version: number | null;
  status: AcademicComplianceSubmissionStatus | "MISSING";
  overdue: boolean;
  lastReviewedAt: string | null;
  reviewReason: string | null;
};

export type AcademicComplianceQueueRow = {
  submissionId: string;
  requirementId: string;
  requirementTitle: string;
  studentProfileId: string;
  studentName: string;
  registerNumber: string | null;
  programmeLabel: string | null;
  sectionLabel: string | null;
  campusLabel: string | null;
  status: AcademicComplianceSubmissionStatus;
  version: number;
  uploadedAt: string;
  originalFileName: string;
};

export type AcademicComplianceChecklistItem = {
  requirementId: string;
  title: string;
  description: string | null;
  category: AcademicComplianceCategory;
  requirementLevel: AcademicComplianceRequirementLevel;
  dueAt: string | null;
  allowedMimeTypes: AcademicDocumentAllowedMime[];
  maxFileSizeBytes: number;
  checklistStatus: AcademicComplianceChecklistStatus;
  submissionId: string | null;
  version: number | null;
  submissionStatus: AcademicComplianceSubmissionStatus | null;
  reviewReason: string | null;
  canUpload: boolean;
};

/** App-level capability matrix — DB RLS remains authoritative. */
export function canManageAcademicComplianceRequirements(role: AcademicDocumentAccessRole) {
  return role === "ACADEMIC_ADMIN";
}

export function canViewAcademicComplianceTracker(role: AcademicDocumentAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR";
}

export function canReviewAcademicComplianceSubmissions(role: AcademicDocumentAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR";
}

export function canUploadAcademicComplianceSubmissions(role: AcademicDocumentAccessRole) {
  // Students upload own submissions only. Staff review via transition RPC.
  return role === "STUDENT";
}

export function canViewAcademicComplianceChecklist(role: AcademicDocumentAccessRole) {
  return role === "STUDENT";
}

export function isAcademicComplianceReasonRequired(
  toStatus: AcademicComplianceSubmissionStatus,
) {
  return (ACADEMIC_COMPLIANCE_REASON_REQUIRED_STATUSES as readonly string[]).includes(toStatus);
}

export function isAllowedAcademicComplianceTransition(
  from: AcademicComplianceSubmissionStatus,
  to: AcademicComplianceSubmissionStatus,
) {
  return ACADEMIC_COMPLIANCE_SUBMISSION_TRANSITIONS[from].includes(to);
}

export function deriveChecklistStatus(input: {
  submissionStatus: AcademicComplianceSubmissionStatus | null;
  dueAt: string | null;
  now?: Date;
}): AcademicComplianceChecklistStatus {
  const now = input.now ?? new Date();
  const status = input.submissionStatus;
  if (status === "VERIFIED") return "VERIFIED";
  if (status === "REJECTED") return "REJECTED";
  if (status === "CORRECTION_REQUIRED") return "CORRECTION_REQUIRED";
  if (status === "UPLOADED" || status === "UNDER_REVIEW") return "PENDING";
  if (input.dueAt) {
    const due = new Date(input.dueAt);
    if (!Number.isNaN(due.getTime()) && due.getTime() < now.getTime()) return "OVERDUE";
  }
  return "MISSING";
}

export function canResubmitComplianceDocument(
  checklistStatus: AcademicComplianceChecklistStatus,
) {
  return (
    checklistStatus === "MISSING" ||
    checklistStatus === "OVERDUE" ||
    checklistStatus === "REJECTED" ||
    checklistStatus === "CORRECTION_REQUIRED"
  );
}
