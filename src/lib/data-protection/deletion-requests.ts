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
  "INVALID_STATE",
  "SELF_APPROVAL_DENIED",
  "SELF_DECISION_DENIED",
  "CONFIRMATION_MISMATCH",
  "ALREADY_APPROVED",
  "ALREADY_REJECTED",
  "ALREADY_CANCELLED",
  "UNAVAILABLE",
] as const;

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
  eligibility: string;
  pendingRequestReference: string | null;
  pendingRequestId: string | null;
  pendingIsOwn: boolean;
};

export type StaffDeletedLeadList = {
  code: "OK" | "NOT_AUTHORIZED" | "UNAVAILABLE";
  total: number;
  limit: number;
  offset: number;
  items: StaffDeletedLeadForRequest[];
  institutionId: string | null;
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
    retentionNote: asString(record?.retentionNote) ?? "Retention policy not configured.",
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
      items.push({
        leadId: row.leadId,
        leadNumber: row.leadNumber,
        displayName: row.displayName,
        source: asString(row.source),
        deletedAt: row.deletedAt,
        deletedByName: asString(row.deletedByName),
        eligibility: asString(row.eligibility) ?? "NOT_FOUND",
        pendingRequestReference: asString(row.pendingRequestReference),
        pendingRequestId: asString(row.pendingRequestId),
        pendingIsOwn: row.pendingIsOwn === true,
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
