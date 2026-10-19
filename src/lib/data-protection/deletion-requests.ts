export const DELETION_REQUEST_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export type DeletionRequestStatus = (typeof DELETION_REQUEST_STATUSES)[number];

export const DELETION_REQUEST_CODES = [
  "OK",
  "CREATED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "ELIGIBLE",
  "NOT_AUTHORIZED",
  "NOT_FOUND",
  "VALIDATION_ERROR",
  "DUPLICATE_PENDING",
  "LEAD_NOT_DELETED",
  "LEAD_RESTORED",
  "ARCHIVE_MISSING",
  "LEGAL_HOLD_ACTIVE",
  "RETENTION_BLOCKED",
  "INVALID_STATE",
  "SELF_APPROVAL_DENIED",
  "SELF_DECISION_DENIED",
  "CONFIRMATION_MISMATCH",
  "ALREADY_APPROVED",
  "ALREADY_REJECTED",
  "ALREADY_CANCELLED",
  "UNAVAILABLE",
] as const;

/** Soft staff/GSA indicator codes — never include confidential hold reasons. */
export const GOVERNANCE_SOFT_STATUSES = [
  "RETENTION_ACTIVE",
  "LEGAL_HOLD_ACTIVE",
  "REVIEW_REQUIRED",
  "DELETION_BLOCKED",
] as const;

export type GovernanceSoftStatus = (typeof GOVERNANCE_SOFT_STATUSES)[number];

export type RetentionGovernanceSummary = {
  available: boolean;
  failClosed: boolean;
  recordCategory: string | null;
  eligibilityStatus: string | null;
  softStatus: GovernanceSoftStatus | string | null;
  policyId: string | null;
  policyVersion: number | null;
  policyStatus: string | null;
  retentionDurationDays: number | null;
  retentionStartEvent: string | null;
  retentionExpiresAt: string | null;
  requiresApproval: boolean;
  deletionRequestStatus: string | null;
  activeHold: boolean;
  activeHoldCount: number;
  blockingReasons: string[];
  retentionNote: string;
  physicalPurgeAuthorized: false;
};

export type DeletionRequestCode = (typeof DELETION_REQUEST_CODES)[number];

export type DeletionRequestFilterOption = {
  id: string;
  name: string;
};

export type DeletionRequestListItem = {
  id: string;
  requestReference: string;
  recordType: "ADMISSIONS_LEAD";
  institutionId: string;
  institutionName: string;
  leadId: string;
  leadNumber: string;
  displayName: string;
  requesterUserId: string;
  requesterName: string;
  reasonSummary: string;
  status: DeletionRequestStatus;
  requestedAt: string;
  reviewedAt: string | null;
  isOwn: boolean;
};

export type DeletionRequestSummary = {
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
  total: number;
};

export type DeletionRequestList = {
  code: "OK" | "NOT_AUTHORIZED" | "UNAVAILABLE";
  summary: DeletionRequestSummary;
  total: number;
  limit: number;
  offset: number;
  items: DeletionRequestListItem[];
  institutions: DeletionRequestFilterOption[];
  requesters: DeletionRequestFilterOption[];
  viewerIsGlobalSuperAdmin: boolean;
};

export type DeletionRequestAuditItem = {
  at: string;
  action: string;
  result: string | null;
  role: string | null;
  reason: string | null;
  requestId: string | null;
};

export type DeletionRequestPreview = {
  code: DeletionRequestCode;
  id: string | null;
  requestReference: string | null;
  recordType: "ADMISSIONS_LEAD" | null;
  status: DeletionRequestStatus | null;
  leadId: string | null;
  leadNumber: string | null;
  displayName: string | null;
  institutionId: string | null;
  institutionName: string | null;
  requesterUserId: string | null;
  requesterName: string | null;
  requestedAt: string | null;
  requestReason: string | null;
  reviewerUserId: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  cancelledAt: string | null;
  softDeleted: boolean;
  deletedAt: string | null;
  source: string | null;
  eligibility: string | null;
  decisionEligible: boolean;
  canCancel: boolean;
  canApprove: boolean;
  canReject: boolean;
  retentionNote: string;
  retentionGovernance: RetentionGovernanceSummary | null;
  purgeAuthorized: false;
  dependencies: {
    applications: number;
    convertedApplicant: boolean;
    followups: number;
    calls: number;
  };
  warnings: string[];
  expectedOutcome: string | null;
  audit: DeletionRequestAuditItem[];
  message: string | null;
  requestId: string | null;
  idempotent: boolean;
};

export type StaffDeletedLeadForRequest = {
  leadId: string;
  leadNumber: string;
  displayName: string;
  source: string | null;
  deletedAt: string;
  deletedByName: string | null;
  deletionReason?: string | null;
  eligibility: string;
  pendingRequestReference: string | null;
  pendingRequestId: string | null;
  pendingIsOwn: boolean;
  reviewStatus?: DeletionRequestStatus | null;
  batchReference?: string | null;
  selectable?: boolean;
};

export type StaffDeletedLeadList = {
  code: "OK" | "NOT_AUTHORIZED" | "UNAVAILABLE";
  total: number;
  limit: number;
  offset: number;
  items: StaffDeletedLeadForRequest[];
  institutionId: string | null;
  archivedDate?: string | null;
  timezone?: string | null;
};

export type DeletionRequestMutationResult = {
  code: DeletionRequestCode;
  id: string | null;
  requestReference: string | null;
  status: DeletionRequestStatus | null;
  requestId: string | null;
  message: string | null;
  purgeAuthorized: false;
  idempotent: boolean;
};

export const DELETION_BATCH_STATUSES = [
  "PENDING",
  "PARTIALLY_REVIEWED",
  "APPROVED",
  "REJECTED",
  "COMPLETED_MIXED",
  "CANCELLED",
] as const;

export type DeletionBatchStatus = (typeof DELETION_BATCH_STATUSES)[number];

export type DeletedLeadDateGroup = {
  archivedDate: string;
  archivedTotal: number;
  awaitingRequest: number;
  pendingReview: number;
  approved: number;
  rejected: number;
  cancelled: number;
};

export type DeletedLeadDateGroupList = {
  code: "OK" | "NOT_AUTHORIZED" | "UNAVAILABLE";
  timezone: string | null;
  total: number;
  limit: number;
  offset: number;
  items: DeletedLeadDateGroup[];
  institutionId: string | null;
};

export type DeletionBatchListItem = {
  id: string;
  batchReference: string;
  institutionId: string;
  institutionName: string;
  requestedByUserId: string;
  requesterName: string;
  commonReason: string;
  status: DeletionBatchStatus;
  requestedAt: string;
  itemTotal: number;
  pendingTotal: number;
};

export type DeletionBatchList = {
  code: "OK" | "NOT_AUTHORIZED" | "UNAVAILABLE";
  total: number;
  limit: number;
  offset: number;
  items: DeletionBatchListItem[];
  viewerIsGlobalSuperAdmin: boolean;
};

export type DeletionBatchDetailItem = {
  id: string;
  requestReference: string;
  leadId: string;
  leadNumber: string;
  displayName: string;
  deletionReason: string | null;
  deletedAt: string | null;
  status: DeletionRequestStatus;
  requestReason: string;
  decisionReason: string | null;
  requestedAt: string;
  reviewedAt: string | null;
  eligibility: string;
  decisionEligible: boolean;
};

export type DeletionBatchDetail = {
  code: DeletionRequestCode;
  id: string | null;
  batchReference: string | null;
  institutionId: string | null;
  institutionName: string | null;
  requestedByUserId: string | null;
  requesterName: string | null;
  commonReason: string | null;
  status: DeletionBatchStatus | null;
  requestedAt: string | null;
  itemTotal: number;
  pendingTotal: number;
  approvedTotal: number;
  rejectedTotal: number;
  items: DeletionBatchDetailItem[];
  viewerIsGlobalSuperAdmin: boolean;
  purgeAuthorized: false;
  message: string | null;
};

export type DeletionBatchMutationResult = {
  code: DeletionRequestCode;
  id: string | null;
  batchReference: string | null;
  status: DeletionBatchStatus | string | null;
  requestId: string | null;
  message: string | null;
  createdCount: number;
  duplicateCount: number;
  failedCount: number;
  approvedCount: number;
  rejectedCount: number;
  skippedCount: number;
  items: Array<{
    leadId?: string;
    id?: string;
    requestReference?: string;
    code: string;
    status?: string;
  }>;
  purgeAuthorized: false;
  idempotent: boolean;
};

const EMPTY_SUMMARY: DeletionRequestSummary = {
  pending: 0,
  approved: 0,
  rejected: 0,
  cancelled: 0,
  total: 0,
};

const EMPTY_DEPENDENCIES: DeletionRequestPreview["dependencies"] = {
  applications: 0,
  convertedApplicant: false,
  followups: 0,
  calls: 0,
};

export function isDeletionRequestStatus(value: string): value is DeletionRequestStatus {
  return (DELETION_REQUEST_STATUSES as readonly string[]).includes(value);
}

export function isDeletionRequestCode(value: string): value is DeletionRequestCode {
  return (DELETION_REQUEST_CODES as readonly string[]).includes(value);
}

export function deletionRequestStatusLabel(status: DeletionRequestStatus) {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "APPROVED":
      return "Approved";
    case "REJECTED":
      return "Rejected";
    case "CANCELLED":
      return "Cancelled";
  }
}

export function isDeletionBatchStatus(value: string): value is DeletionBatchStatus {
  return (DELETION_BATCH_STATUSES as readonly string[]).includes(value);
}

export function deletionBatchStatusLabel(status: DeletionBatchStatus) {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "PARTIALLY_REVIEWED":
      return "Partially reviewed";
    case "APPROVED":
      return "Approved";
    case "REJECTED":
      return "Rejected";
    case "COMPLETED_MIXED":
      return "Completed (mixed)";
    case "CANCELLED":
      return "Cancelled";
  }
}

export function deriveDeletionBatchStatus(counts: {
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
  total: number;
}): DeletionBatchStatus {
  const { pending, approved, rejected, cancelled, total } = counts;
  if (total <= 0) return "CANCELLED";
  if (pending === total) return "PENDING";
  if (pending > 0 && approved + rejected + cancelled > 0) return "PARTIALLY_REVIEWED";
  if (approved === total) return "APPROVED";
  if (rejected === total) return "REJECTED";
  if (cancelled === total) return "CANCELLED";
  return "COMPLETED_MIXED";
}

export function governanceSoftStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "LEGAL_HOLD_ACTIVE":
      return "LEGAL HOLD ACTIVE";
    case "RETENTION_ACTIVE":
      return "RETENTION ACTIVE";
    case "DELETION_BLOCKED":
      return "DELETION BLOCKED";
    case "REVIEW_REQUIRED":
      return "REVIEW REQUIRED";
    default:
      return "REVIEW REQUIRED";
  }
}

/** Maps deletion-request eligibility codes to soft staff-safe labels. */
export function softGovernanceLabelFromEligibility(eligibility: string | null | undefined): string {
  switch (eligibility) {
    case "LEGAL_HOLD_ACTIVE":
      return governanceSoftStatusLabel("LEGAL_HOLD_ACTIVE");
    case "ELIGIBLE":
      return governanceSoftStatusLabel("RETENTION_ACTIVE");
    case "LEAD_RESTORED":
    case "ARCHIVE_MISSING":
    case "NOT_FOUND":
      return governanceSoftStatusLabel("DELETION_BLOCKED");
    default:
      return governanceSoftStatusLabel("REVIEW_REQUIRED");
  }
}

function parseRetentionGovernanceSummary(value: unknown): RetentionGovernanceSummary | null {
  const record = asRecord(value);
  if (!record) return null;
  const reasons = Array.isArray(record.blockingReasons)
    ? record.blockingReasons.filter((item): item is string => typeof item === "string")
    : [];
  return {
    available: record.available === true,
    failClosed: record.failClosed === true || record.available !== true,
    recordCategory: asString(record.recordCategory),
    eligibilityStatus: asString(record.eligibilityStatus),
    softStatus: asString(record.softStatus),
    policyId: asString(record.policyId),
    policyVersion:
      typeof record.policyVersion === "number" ? record.policyVersion : null,
    policyStatus: asString(record.policyStatus),
    retentionDurationDays:
      typeof record.retentionDurationDays === "number" ? record.retentionDurationDays : null,
    retentionStartEvent: asString(record.retentionStartEvent),
    retentionExpiresAt: asString(record.retentionExpiresAt),
    requiresApproval: record.requiresApproval !== false,
    deletionRequestStatus: asString(record.deletionRequestStatus),
    activeHold: record.activeHold === true,
    activeHoldCount: asNumber(record.activeHoldCount),
    blockingReasons: reasons,
    retentionNote:
      asString(record.retentionNote) ??
      "Retention governance unavailable. Fail closed: no purge.",
    physicalPurgeAuthorized: false,
  };
}

export function deletionRequestCodeLabel(code: DeletionRequestCode) {
  switch (code) {
    case "OK":
      return "Ready";
    case "CREATED":
      return "Request created";
    case "APPROVED":
      return "Approved";
    case "REJECTED":
      return "Rejected";
    case "CANCELLED":
      return "Cancelled";
    case "ELIGIBLE":
      return "Eligible";
    case "NOT_AUTHORIZED":
      return "Not authorized";
    case "NOT_FOUND":
      return "Not found";
    case "VALIDATION_ERROR":
      return "Validation error";
    case "DUPLICATE_PENDING":
      return "Pending request already exists";
    case "LEAD_NOT_DELETED":
      return "Lead is not soft-deleted";
    case "LEAD_RESTORED":
      return "Lead was restored";
    case "ARCHIVE_MISSING":
      return "Deletion archive missing";
    case "LEGAL_HOLD_ACTIVE":
      return "Legal hold active";
    case "RETENTION_BLOCKED":
      return "Retention period not expired";
    case "INVALID_STATE":
      return "Request is no longer pending";
    case "SELF_APPROVAL_DENIED":
    case "SELF_DECISION_DENIED":
      return "You cannot decide on your own request";
    case "CONFIRMATION_MISMATCH":
      return "Confirmation does not match";
    case "ALREADY_APPROVED":
      return "Already approved";
    case "ALREADY_REJECTED":
      return "Already rejected";
    case "ALREADY_CANCELLED":
      return "Already cancelled";
    case "UNAVAILABLE":
      return "Deletion requests are not available yet";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asCode(value: unknown): DeletionRequestCode {
  return typeof value === "string" && isDeletionRequestCode(value) ? value : "UNAVAILABLE";
}

function asStatus(value: unknown): DeletionRequestStatus | null {
  return typeof value === "string" && isDeletionRequestStatus(value) ? value : null;
}

function asOptions(value: unknown): DeletionRequestFilterOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record || typeof record.id !== "string" || typeof record.name !== "string") return [];
    return [{ id: record.id, name: record.name }];
  });
}

function asAudit(value: unknown): DeletionRequestAuditItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record || typeof record.at !== "string" || typeof record.action !== "string") return [];
    return [
      {
        at: record.at,
        action: record.action,
        result: asString(record.result),
        role: asString(record.role),
        reason: asString(record.reason),
        requestId: asString(record.requestId),
      },
    ];
  });
}

function asListItems(value: unknown): DeletionRequestListItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record) return [];
    const status = asStatus(record.status);
    if (
      typeof record.id !== "string" ||
      typeof record.requestReference !== "string" ||
      typeof record.institutionId !== "string" ||
      typeof record.institutionName !== "string" ||
      typeof record.leadId !== "string" ||
      typeof record.leadNumber !== "string" ||
      typeof record.displayName !== "string" ||
      typeof record.requesterUserId !== "string" ||
      typeof record.requesterName !== "string" ||
      typeof record.requestedAt !== "string" ||
      !status
    ) {
      return [];
    }
    return [
      {
        id: record.id,
        requestReference: record.requestReference,
        recordType: "ADMISSIONS_LEAD",
        institutionId: record.institutionId,
        institutionName: record.institutionName,
        leadId: record.leadId,
        leadNumber: record.leadNumber,
        displayName: record.displayName,
        requesterUserId: record.requesterUserId,
        requesterName: record.requesterName,
        reasonSummary: asString(record.reasonSummary) ?? "",
        status,
        requestedAt: record.requestedAt,
        reviewedAt: asString(record.reviewedAt),
        isOwn: record.isOwn === true,
      },
    ];
  });
}

export function parseDeletionRequestList(value: unknown): DeletionRequestList {
  const record = asRecord(value);
  if (!record) {
    return {
      code: "UNAVAILABLE",
      summary: EMPTY_SUMMARY,
      total: 0,
      limit: 25,
      offset: 0,
      items: [],
      institutions: [],
      requesters: [],
      viewerIsGlobalSuperAdmin: false,
    };
  }
  const code =
    record.code === "NOT_AUTHORIZED"
      ? "NOT_AUTHORIZED"
      : record.code === "OK"
        ? "OK"
        : "UNAVAILABLE";
  const summary = asRecord(record.summary);
  return {
    code,
    summary: summary
      ? {
          pending: asNumber(summary.pending),
          approved: asNumber(summary.approved),
          rejected: asNumber(summary.rejected),
          cancelled: asNumber(summary.cancelled),
          total: asNumber(summary.total),
        }
      : EMPTY_SUMMARY,
    total: asNumber(record.total),
    limit: asNumber(record.limit) || 25,
    offset: asNumber(record.offset),
    items: code === "OK" ? asListItems(record.items) : [],
    institutions: code === "OK" ? asOptions(record.institutions) : [],
    requesters: code === "OK" ? asOptions(record.requesters) : [],
    viewerIsGlobalSuperAdmin: record.viewerIsGlobalSuperAdmin === true,
  };
}

export function parseDeletionRequestPreview(value: unknown): DeletionRequestPreview {
  const record = asRecord(value);
  const code = asCode(record?.code);
  const hide = code === "NOT_AUTHORIZED" || code === "UNAVAILABLE";
  const deps = asRecord(record?.dependencies);
  return {
    code,
    id: hide ? null : asString(record?.id),
    requestReference: hide ? null : asString(record?.requestReference),
    recordType: hide ? null : "ADMISSIONS_LEAD",
    status: hide ? null : asStatus(record?.status),
    leadId: hide ? null : asString(record?.leadId),
    leadNumber: hide ? null : asString(record?.leadNumber),
    displayName: hide ? null : asString(record?.displayName),
    institutionId: hide ? null : asString(record?.institutionId),
    institutionName: hide ? null : asString(record?.institutionName),
    requesterUserId: hide ? null : asString(record?.requesterUserId),
    requesterName: hide ? null : asString(record?.requesterName),
    requestedAt: hide ? null : asString(record?.requestedAt),
    requestReason: hide ? null : asString(record?.requestReason),
    reviewerUserId: hide ? null : asString(record?.reviewerUserId),
    reviewerName: hide ? null : asString(record?.reviewerName),
    reviewedAt: hide ? null : asString(record?.reviewedAt),
    decisionReason: hide ? null : asString(record?.decisionReason),
    cancelledAt: hide ? null : asString(record?.cancelledAt),
    softDeleted: !hide && record?.softDeleted === true,
    deletedAt: hide ? null : asString(record?.deletedAt),
    source: hide ? null : asString(record?.source),
    eligibility: hide ? null : asString(record?.eligibility),
    decisionEligible: !hide && record?.decisionEligible === true,
    canCancel: !hide && record?.canCancel === true,
    canApprove: !hide && record?.canApprove === true,
    canReject: !hide && record?.canReject === true,
    retentionNote:
      asString(record?.retentionNote) ??
      "Retention governance unavailable. Fail closed: no purge.",
    retentionGovernance: hide ? null : parseRetentionGovernanceSummary(record?.retentionGovernance),
    purgeAuthorized: false,
    dependencies: hide
      ? EMPTY_DEPENDENCIES
      : {
          applications: asNumber(deps?.applications),
          convertedApplicant: deps?.convertedApplicant === true,
          followups: asNumber(deps?.followups),
          calls: asNumber(deps?.calls),
        },
    warnings: Array.isArray(record?.warnings)
      ? record.warnings.filter((item): item is string => typeof item === "string")
      : [],
    expectedOutcome: asString(record?.expectedOutcome),
    audit: hide ? [] : asAudit(record?.audit),
    message: asString(record?.message),
    requestId: asString(record?.requestId),
    idempotent: record?.idempotent === true,
  };
}

export function parseDeletionRequestMutation(value: unknown): DeletionRequestMutationResult {
  const record = asRecord(value);
  return {
    code: asCode(record?.code),
    id: asString(record?.id),
    requestReference: asString(record?.requestReference),
    status: asStatus(record?.status),
    requestId: asString(record?.requestId),
    message: asString(record?.message),
    purgeAuthorized: false,
    idempotent: record?.idempotent === true,
  };
}

export function parseStaffDeletedLeadList(value: unknown): StaffDeletedLeadList {
  const record = asRecord(value);
  if (!record) {
    return {
      code: "UNAVAILABLE",
      total: 0,
      limit: 25,
      offset: 0,
      items: [],
      institutionId: null,
    };
  }
  const code =
    record.code === "NOT_AUTHORIZED"
      ? "NOT_AUTHORIZED"
      : record.code === "OK"
        ? "OK"
        : "UNAVAILABLE";
  const items: StaffDeletedLeadForRequest[] = [];
  if (code === "OK" && Array.isArray(record.items)) {
    for (const item of record.items) {
      const row = asRecord(item);
      if (
        !row ||
        typeof row.leadId !== "string" ||
        typeof row.leadNumber !== "string" ||
        typeof row.displayName !== "string" ||
        typeof row.deletedAt !== "string"
      ) {
        continue;
      }
      const reviewStatus = asStatus(row.reviewStatus);
      const selectable =
        row.selectable === true ||
        (row.eligibility === "ELIGIBLE" && !asString(row.pendingRequestReference));
      items.push({
        leadId: row.leadId,
        leadNumber: row.leadNumber,
        displayName: row.displayName,
        source: asString(row.source),
        deletedAt: row.deletedAt,
        deletedByName: asString(row.deletedByName),
        deletionReason: asString(row.deletionReason),
        eligibility: asString(row.eligibility) ?? "NOT_FOUND",
        pendingRequestReference: asString(row.pendingRequestReference),
        pendingRequestId: asString(row.pendingRequestId),
        pendingIsOwn: row.pendingIsOwn === true,
        reviewStatus,
        batchReference: asString(row.batchReference),
        selectable,
      });
    }
  }
  return {
    code,
    total: asNumber(record.total),
    limit: asNumber(record.limit) || 25,
    offset: asNumber(record.offset),
    items,
    institutionId: asString(record.institutionId),
    archivedDate: asString(record.archivedDate),
    timezone: asString(record.timezone),
  };
}

export function parseDeletedLeadDateGroupList(value: unknown): DeletedLeadDateGroupList {
  const record = asRecord(value);
  if (!record) {
    return {
      code: "UNAVAILABLE",
      timezone: null,
      total: 0,
      limit: 30,
      offset: 0,
      items: [],
      institutionId: null,
    };
  }
  const code =
    record.code === "NOT_AUTHORIZED"
      ? "NOT_AUTHORIZED"
      : record.code === "OK"
        ? "OK"
        : "UNAVAILABLE";
  const items: DeletedLeadDateGroup[] = [];
  if (code === "OK" && Array.isArray(record.items)) {
    for (const item of record.items) {
      const row = asRecord(item);
      if (!row || typeof row.archivedDate !== "string") continue;
      items.push({
        archivedDate: row.archivedDate,
        archivedTotal: asNumber(row.archivedTotal),
        awaitingRequest: asNumber(row.awaitingRequest),
        pendingReview: asNumber(row.pendingReview),
        approved: asNumber(row.approved),
        rejected: asNumber(row.rejected),
        cancelled: asNumber(row.cancelled),
      });
    }
  }
  return {
    code,
    timezone: asString(record.timezone),
    total: asNumber(record.total),
    limit: asNumber(record.limit) || 30,
    offset: asNumber(record.offset),
    items,
    institutionId: asString(record.institutionId),
  };
}

function asBatchStatus(value: unknown): DeletionBatchStatus | null {
  return typeof value === "string" && isDeletionBatchStatus(value) ? value : null;
}

export function parseDeletionBatchList(value: unknown): DeletionBatchList {
  const record = asRecord(value);
  if (!record) {
    return {
      code: "UNAVAILABLE",
      total: 0,
      limit: 25,
      offset: 0,
      items: [],
      viewerIsGlobalSuperAdmin: false,
    };
  }
  const code =
    record.code === "NOT_AUTHORIZED"
      ? "NOT_AUTHORIZED"
      : record.code === "OK"
        ? "OK"
        : "UNAVAILABLE";
  const items: DeletionBatchListItem[] = [];
  if (code === "OK" && Array.isArray(record.items)) {
    for (const item of record.items) {
      const row = asRecord(item);
      const status = asBatchStatus(row?.status);
      if (
        !row ||
        typeof row.id !== "string" ||
        typeof row.batchReference !== "string" ||
        typeof row.institutionId !== "string" ||
        typeof row.institutionName !== "string" ||
        typeof row.requestedByUserId !== "string" ||
        typeof row.requesterName !== "string" ||
        typeof row.requestedAt !== "string" ||
        !status
      ) {
        continue;
      }
      items.push({
        id: row.id,
        batchReference: row.batchReference,
        institutionId: row.institutionId,
        institutionName: row.institutionName,
        requestedByUserId: row.requestedByUserId,
        requesterName: row.requesterName,
        commonReason: asString(row.commonReason) ?? "",
        status,
        requestedAt: row.requestedAt,
        itemTotal: asNumber(row.itemTotal),
        pendingTotal: asNumber(row.pendingTotal),
      });
    }
  }
  return {
    code,
    total: asNumber(record.total),
    limit: asNumber(record.limit) || 25,
    offset: asNumber(record.offset),
    items,
    viewerIsGlobalSuperAdmin: record.viewerIsGlobalSuperAdmin === true,
  };
}

export function parseDeletionBatchDetail(value: unknown): DeletionBatchDetail {
  const record = asRecord(value);
  const code = asCode(record?.code);
  const hide = code === "NOT_AUTHORIZED" || code === "UNAVAILABLE" || code === "NOT_FOUND";
  const items: DeletionBatchDetailItem[] = [];
  if (!hide && Array.isArray(record?.items)) {
    for (const item of record.items) {
      const row = asRecord(item);
      const status = asStatus(row?.status);
      if (
        !row ||
        typeof row.id !== "string" ||
        typeof row.requestReference !== "string" ||
        typeof row.leadId !== "string" ||
        typeof row.leadNumber !== "string" ||
        typeof row.displayName !== "string" ||
        typeof row.requestedAt !== "string" ||
        !status
      ) {
        continue;
      }
      items.push({
        id: row.id,
        requestReference: row.requestReference,
        leadId: row.leadId,
        leadNumber: row.leadNumber,
        displayName: row.displayName,
        deletionReason: asString(row.deletionReason),
        deletedAt: asString(row.deletedAt),
        status,
        requestReason: asString(row.requestReason) ?? "",
        decisionReason: asString(row.decisionReason),
        requestedAt: row.requestedAt,
        reviewedAt: asString(row.reviewedAt),
        eligibility: asString(row.eligibility) ?? "NOT_FOUND",
        decisionEligible: row.decisionEligible === true,
      });
    }
  }
  return {
    code,
    id: hide ? null : asString(record?.id),
    batchReference: hide ? null : asString(record?.batchReference),
    institutionId: hide ? null : asString(record?.institutionId),
    institutionName: hide ? null : asString(record?.institutionName),
    requestedByUserId: hide ? null : asString(record?.requestedByUserId),
    requesterName: hide ? null : asString(record?.requesterName),
    commonReason: hide ? null : asString(record?.commonReason),
    status: hide ? null : asBatchStatus(record?.status),
    requestedAt: hide ? null : asString(record?.requestedAt),
    itemTotal: asNumber(record?.itemTotal),
    pendingTotal: asNumber(record?.pendingTotal),
    approvedTotal: asNumber(record?.approvedTotal),
    rejectedTotal: asNumber(record?.rejectedTotal),
    items,
    viewerIsGlobalSuperAdmin: record?.viewerIsGlobalSuperAdmin === true,
    purgeAuthorized: false,
    message: asString(record?.message),
  };
}

export function parseDeletionBatchMutation(value: unknown): DeletionBatchMutationResult {
  const record = asRecord(value);
  const items: DeletionBatchMutationResult["items"] = [];
  if (Array.isArray(record?.items)) {
    for (const item of record.items) {
      const row = asRecord(item);
      if (!row || typeof row.code !== "string") continue;
      items.push({
        leadId: asString(row.leadId) ?? undefined,
        id: asString(row.id) ?? undefined,
        requestReference: asString(row.requestReference) ?? undefined,
        code: row.code,
        status: asString(row.status) ?? undefined,
      });
    }
  }
  return {
    code: asCode(record?.code),
    id: asString(record?.id),
    batchReference: asString(record?.batchReference),
    status: asString(record?.status),
    requestId: asString(record?.requestId),
    message: asString(record?.message),
    createdCount: asNumber(record?.createdCount),
    duplicateCount: asNumber(record?.duplicateCount),
    failedCount: asNumber(record?.failedCount),
    approvedCount: asNumber(record?.approvedCount),
    rejectedCount: asNumber(record?.rejectedCount),
    skippedCount: asNumber(record?.skippedCount),
    items,
    purgeAuthorized: false,
    idempotent: record?.idempotent === true,
  };
}

export function isRpcMissingError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const message = (error.message ?? "").toLowerCase();
  return (
    code === "PGRST202" ||
    code === "42883" ||
    message.includes("could not find the function") ||
    message.includes("does not exist")
  );
}
