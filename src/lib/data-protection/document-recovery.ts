/**
 * Phase 4 document quarantine & recovery (client-safe types and helpers).
 *
 * Scope: Admissions application documents with type category OTHER and status
 * UPLOADED | REJECTED only. The original Storage object is never physically removed.
 */

export const DOCUMENT_RECOVERY_QUARANTINE_BUCKET = "document-recovery-quarantine";
export const DOCUMENT_RECOVERY_ORIGINAL_BUCKET = "admission-documents";
export const DOCUMENT_RECOVERY_ENTITY_TYPE = "ADMISSIONS_APPLICATION_DOCUMENT";
export const DOCUMENT_RECOVERY_SUPPORTED_CATEGORY = "OTHER";
export const DOCUMENT_RECOVERY_ELIGIBLE_DOCUMENT_STATUSES = ["UPLOADED", "REJECTED"] as const;
export const DOCUMENT_RECOVERY_MIN_REASON_LENGTH = 10;
export const DOCUMENT_RECOVERY_MIN_KEY_LENGTH = 8;
export const DOCUMENT_RECOVERY_MAX_FILE_BYTES = 26_214_400;

export const DOCUMENT_RECOVERY_OPERATION_STATUSES = [
  "PENDING",
  "COPYING",
  "QUARANTINED",
  "RESTORING",
  "RESTORED",
  "FAILED",
  "NEEDS_RECONCILIATION",
] as const;

export type DocumentRecoveryOperationStatus =
  (typeof DOCUMENT_RECOVERY_OPERATION_STATUSES)[number];

export const DOCUMENT_RECOVERY_ELIGIBILITIES = [
  "ELIGIBLE",
  "CONFLICT",
  "PROTECTED",
  "UNSUPPORTED",
  "INELIGIBLE",
] as const;

export type DocumentRecoveryEligibility = (typeof DOCUMENT_RECOVERY_ELIGIBILITIES)[number];

/** Statuses from which a Global Super Admin may attempt restore. */
export const DOCUMENT_RECOVERY_RESTORABLE_STATUSES: readonly DocumentRecoveryOperationStatus[] = [
  "QUARANTINED",
  "RESTORING",
  "NEEDS_RECONCILIATION",
];

export type DocumentRecoveryStatusFilter = "ALL" | DocumentRecoveryOperationStatus;
export type DocumentRecoverySort = "initiated_desc" | "initiated_asc";

export type DocumentRecoveryListItem = {
  id: string;
  institutionId: string;
  institutionName: string;
  documentId: string;
  applicationId: string | null;
  documentCategory: string;
  originalFileName: string | null;
  operationStatus: DocumentRecoveryOperationStatus;
  eligibility: DocumentRecoveryEligibility;
  quarantineReason: string;
  initiatedBy: string;
  initiatedByName: string | null;
  initiatedAt: string;
  restoredBy: string | null;
  restoredByName: string | null;
  restoredAt: string | null;
  fileSizeBytes: number | null;
  contentType: string | null;
  checksumPrefix: string | null;
  failureCode: string | null;
  failureReason: string | null;
  canRestore: boolean;
};

export type DocumentRecoverySummary = {
  total: number;
  quarantined: number;
  restored: number;
  inProgress: number;
  needsAttention: number;
};

export type DocumentRecoveryFilterOption = {
  id: string;
  name: string;
};

export type DocumentRecoveryListPayload = {
  code: "OK" | "UNAVAILABLE";
  summary: DocumentRecoverySummary;
  total: number;
  limit: number;
  offset: number;
  items: DocumentRecoveryListItem[];
  institutions: DocumentRecoveryFilterOption[];
};

export type DocumentRestorePreview = {
  item: DocumentRecoveryListItem;
  canRestore: boolean;
  hasConflict: boolean;
  conflictDocumentId: string | null;
  originalRetained: true;
  purgeAuthorized: false;
  warnings: string[];
  expectedOutcome: string;
};

export type DocumentQuarantineResult = {
  recoveryId: string;
  documentId: string;
  status: DocumentRecoveryOperationStatus;
  idempotent: boolean;
};

export type DocumentRestoreResult = {
  recoveryId: string;
  documentId: string;
  status: DocumentRecoveryOperationStatus;
  idempotent: boolean;
};

export const EMPTY_DOCUMENT_RECOVERY_SUMMARY: DocumentRecoverySummary = {
  total: 0,
  quarantined: 0,
  restored: 0,
  inProgress: 0,
  needsAttention: 0,
};

export function emptyDocumentRecoveryList(
  code: DocumentRecoveryListPayload["code"] = "OK",
  limit = 25,
  offset = 0,
): DocumentRecoveryListPayload {
  return {
    code,
    summary: { ...EMPTY_DOCUMENT_RECOVERY_SUMMARY },
    total: 0,
    limit,
    offset,
    items: [],
    institutions: [],
  };
}

export function isDocumentRecoveryStatus(value: unknown): value is DocumentRecoveryOperationStatus {
  return (
    typeof value === "string" &&
    (DOCUMENT_RECOVERY_OPERATION_STATUSES as readonly string[]).includes(value)
  );
}

export function isDocumentRecoveryEligibility(value: unknown): value is DocumentRecoveryEligibility {
  return (
    typeof value === "string" &&
    (DOCUMENT_RECOVERY_ELIGIBILITIES as readonly string[]).includes(value)
  );
}

export function parseDocumentRecoveryStatusFilter(value: unknown): DocumentRecoveryStatusFilter {
  return isDocumentRecoveryStatus(value) ? value : "ALL";
}

export function parseDocumentRecoverySort(value: unknown): DocumentRecoverySort {
  return value === "initiated_asc" ? "initiated_asc" : "initiated_desc";
}

export function canRestoreDocumentRecovery(
  status: DocumentRecoveryOperationStatus,
  hasRecoveryCopy: boolean,
) {
  return hasRecoveryCopy && DOCUMENT_RECOVERY_RESTORABLE_STATUSES.includes(status);
}

export function documentRecoveryStatusLabel(status: DocumentRecoveryOperationStatus) {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "COPYING":
      return "Copying";
    case "QUARANTINED":
      return "Quarantined";
    case "RESTORING":
      return "Restoring";
    case "RESTORED":
      return "Restored";
    case "FAILED":
      return "Failed";
    case "NEEDS_RECONCILIATION":
      return "Needs reconciliation";
    default:
      return status;
  }
}

export function documentRecoveryEligibilityLabel(value: DocumentRecoveryEligibility) {
  switch (value) {
    case "ELIGIBLE":
      return "Eligible";
    case "CONFLICT":
      return "Conflict";
    case "PROTECTED":
      return "Protected";
    case "UNSUPPORTED":
      return "Not supported";
    case "INELIGIBLE":
      return "Ineligible";
    default:
      return value;
  }
}

/** Short, non-sensitive checksum prefix for display (never the full digest). */
export function checksumPrefix(value: string | null | undefined) {
  if (!value) return null;
  return value.slice(0, 12);
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}

export type DocumentRecoveryRpcFailure = {
  code: "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "CONFLICT" | "INTERNAL_ERROR";
  message: string;
};

/**
 * Maps `DATA_PROTECTION_*` RPC exception messages to safe AppError-shaped failures.
 * Returns INTERNAL_ERROR for anything unrecognised so raw SQL text never leaks.
 */
export function mapDocumentRecoveryRpcError(
  error: { message?: string | null; code?: string | null } | null | undefined,
): DocumentRecoveryRpcFailure {
  const message = error?.message ?? "";
  const detail = (prefix: string) =>
    message.slice(message.indexOf(prefix) + prefix.length).replace(/^:\s*/, "").trim();

  if (message.includes("DATA_PROTECTION_FORBIDDEN")) {
    return { code: "FORBIDDEN", message: "You do not have access." };
  }
  if (message.includes("DATA_PROTECTION_NOT_FOUND")) {
    return { code: "NOT_FOUND", message: "Document recovery record was not found." };
  }
  if (message.includes("DATA_PROTECTION_VALIDATION")) {
    return {
      code: "VALIDATION_ERROR",
      message: detail("DATA_PROTECTION_VALIDATION") || "Please check the submitted information.",
    };
  }
  if (message.includes("DATA_PROTECTION_PROTECTED")) {
    return {
      code: "VALIDATION_ERROR",
      message: detail("DATA_PROTECTION_PROTECTED") || "This document cannot be quarantined.",
    };
  }
  if (message.includes("DATA_PROTECTION_UNSUPPORTED")) {
    return {
      code: "VALIDATION_ERROR",
      message: detail("DATA_PROTECTION_UNSUPPORTED") || "This document is not supported.",
    };
  }
  if (message.includes("DATA_PROTECTION_CONFLICT")) {
    return {
      code: "CONFLICT",
      message: detail("DATA_PROTECTION_CONFLICT") || "This action conflicts with the current state.",
    };
  }
  if (error?.code === "23505") {
    return { code: "CONFLICT", message: "This request was already recorded." };
  }
  return { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." };
}

export function isRpcMissingError(error: { code?: string | null; message?: string | null } | null) {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /could not find the (function|table)/i.test(error.message ?? "")
  );
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

export type DocumentRecoveryRow = Record<string, unknown>;

/**
 * Parses a `data_protection_document_recovery` row (snake_case). Object and bucket paths are
 * intentionally dropped — they are server-only.
 */
export function parseDocumentRecoveryRow(
  row: DocumentRecoveryRow,
  extras: {
    institutionName?: string | null;
    originalFileName?: string | null;
    initiatedByName?: string | null;
    restoredByName?: string | null;
  } = {},
): DocumentRecoveryListItem | null {
  const id = str(row.id);
  const institutionId = str(row.institution_id);
  const documentId = str(row.original_document_id);
  const status = row.operation_status;
  if (!id || !institutionId || !documentId || !isDocumentRecoveryStatus(status)) return null;
  const eligibility = isDocumentRecoveryEligibility(row.eligibility) ? row.eligibility : "ELIGIBLE";
  const hasCopy = Boolean(str(row.recovery_object_path)) && Boolean(str(row.content_checksum_sha256));
  return {
    id,
    institutionId,
    institutionName: extras.institutionName ?? "Institution",
    documentId,
    applicationId: str(row.application_id),
    documentCategory: str(row.document_category) ?? DOCUMENT_RECOVERY_SUPPORTED_CATEGORY,
    originalFileName: extras.originalFileName ?? null,
    operationStatus: status,
    eligibility,
    quarantineReason: str(row.quarantine_reason) ?? "",
    initiatedBy: str(row.initiated_by) ?? "",
    initiatedByName: extras.initiatedByName ?? null,
    initiatedAt: str(row.initiated_at) ?? "",
    restoredBy: str(row.restored_by),
    restoredByName: extras.restoredByName ?? null,
    restoredAt: str(row.restored_at),
    fileSizeBytes: num(row.file_size_bytes),
    contentType: str(row.content_type),
    checksumPrefix: checksumPrefix(str(row.content_checksum_sha256)),
    failureCode: str(row.failure_code),
    failureReason: str(row.failure_reason),
    canRestore: canRestoreDocumentRecovery(status, hasCopy),
  };
}

export function summarizeDocumentRecoveryStatuses(
  statuses: ReadonlyArray<string | null | undefined>,
): DocumentRecoverySummary {
  const summary: DocumentRecoverySummary = { ...EMPTY_DOCUMENT_RECOVERY_SUMMARY };
  for (const status of statuses) {
    if (!isDocumentRecoveryStatus(status)) continue;
    summary.total += 1;
    if (status === "QUARANTINED") summary.quarantined += 1;
    else if (status === "RESTORED") summary.restored += 1;
    else if (status === "PENDING" || status === "COPYING" || status === "RESTORING") {
      summary.inProgress += 1;
    } else summary.needsAttention += 1;
  }
  return summary;
}

export function documentRestoreExpectedOutcome(hasConflict: boolean) {
  if (hasConflict) {
    return "Restore is blocked: another current document already occupies this document type for the application.";
  }
  return "The document becomes visible again in Admissions. The quarantine copy is verified first and no Storage object is deleted.";
}
