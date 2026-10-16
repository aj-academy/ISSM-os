export const LEAD_RESTORE_CODES = [
  "ELIGIBLE",
  "ALREADY_RESTORED",
  "DEPENDENCY_CONFLICT",
  "DUPLICATE_CONFLICT",
  "NOT_AUTHORIZED",
  "NOT_FOUND",
  "RESTORE_FAILED",
  "RESTORED",
  "OK",
] as const;

export type LeadRestoreCode = (typeof LEAD_RESTORE_CODES)[number];

export type LeadRestoreDependencies = {
  followups: number;
  calls: number;
  activityEvents: number;
  communicationJobs: number;
  reminders: number;
};

export type LeadRestoreAuditItem = {
  at: string;
  action: string;
  result: string | null;
  role: string | null;
  reason: string | null;
  requestId: string | null;
};

export type LeadRestorePreview = {
  code: LeadRestoreCode;
  leadId: string | null;
  leadNumber: string | null;
  displayName: string | null;
  institutionId: string | null;
  institutionName: string | null;
  campusSupported: false;
  source: string | null;
  deletedAt: string | null;
  deletedByName: string | null;
  deletionReason: string | null;
  dependencies: LeadRestoreDependencies;
  warnings: string[];
  expectedOutcome: string | null;
  audit: LeadRestoreAuditItem[];
  message: string | null;
  requestId: string | null;
  idempotent: boolean;
};

export type DeletedLeadListItem = {
  leadId: string;
  leadNumber: string;
  displayName: string;
  source: string | null;
  deletedAt: string;
  deletedBy: string | null;
  deletedByName: string | null;
  deletionReason: string | null;
  institutionId: string;
  institutionName: string;
  code: LeadRestoreCode;
  campusSupported: false;
};

export type DeletedLeadTrashSummary = {
  totalDeleted: number;
  eligible: number;
  recentlyDeleted: number;
  restored: number;
  conflicts: number;
};

export type DeletedLeadFilterOption = {
  id: string;
  name: string;
};

export type DeletedLeadTrashList = {
  code: "OK" | "NOT_AUTHORIZED";
  summary: DeletedLeadTrashSummary;
  total: number;
  limit: number;
  offset: number;
  items: DeletedLeadListItem[];
  institutions: DeletedLeadFilterOption[];
  deletedBy: DeletedLeadFilterOption[];
  campusSupported: false;
};

const EMPTY_DEPENDENCIES: LeadRestoreDependencies = {
  followups: 0,
  calls: 0,
  activityEvents: 0,
  communicationJobs: 0,
  reminders: 0,
};

export function isLeadRestoreCode(value: string): value is LeadRestoreCode {
  return (LEAD_RESTORE_CODES as readonly string[]).includes(value);
}

export function leadRestoreCodeLabel(code: LeadRestoreCode) {
  switch (code) {
    case "ELIGIBLE":
      return "Eligible";
    case "ALREADY_RESTORED":
      return "Restored";
    case "DEPENDENCY_CONFLICT":
      return "Dependency conflict";
    case "DUPLICATE_CONFLICT":
      return "Duplicate conflict";
    case "NOT_AUTHORIZED":
      return "Not authorized";
    case "NOT_FOUND":
      return "Not found";
    case "RESTORE_FAILED":
      return "Restore failed";
    case "RESTORED":
      return "Restored";
    case "OK":
      return "Ready";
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

function asCode(value: unknown): LeadRestoreCode {
  return typeof value === "string" && isLeadRestoreCode(value) ? value : "RESTORE_FAILED";
}

function asDependencies(value: unknown): LeadRestoreDependencies {
  const record = asRecord(value);
  if (!record) return EMPTY_DEPENDENCIES;
  return {
    followups: asNumber(record.followups),
    calls: asNumber(record.calls),
    activityEvents: asNumber(record.activityEvents),
    communicationJobs: asNumber(record.communicationJobs),
    reminders: asNumber(record.reminders),
  };
}

function asAudit(value: unknown): LeadRestoreAuditItem[] {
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

export function parseLeadRestorePreview(value: unknown): LeadRestorePreview {
  const record = asRecord(value);
  const code = asCode(record?.code);
  return {
    code,
    leadId: code === "NOT_AUTHORIZED" ? null : asString(record?.leadId),
    leadNumber: code === "NOT_AUTHORIZED" ? null : asString(record?.leadNumber),
    displayName: code === "NOT_AUTHORIZED" ? null : asString(record?.displayName),
    institutionId: code === "NOT_AUTHORIZED" ? null : asString(record?.institutionId),
    institutionName: code === "NOT_AUTHORIZED" ? null : asString(record?.institutionName),
    campusSupported: false,
    source: code === "NOT_AUTHORIZED" ? null : asString(record?.source),
    deletedAt: code === "NOT_AUTHORIZED" ? null : asString(record?.deletedAt),
    deletedByName: code === "NOT_AUTHORIZED" ? null : asString(record?.deletedByName),
    deletionReason: asString(record?.deletionReason),
    dependencies: code === "NOT_AUTHORIZED" ? EMPTY_DEPENDENCIES : asDependencies(record?.dependencies),
    warnings: Array.isArray(record?.warnings)
      ? record.warnings.filter((item): item is string => typeof item === "string")
      : [],
    expectedOutcome: asString(record?.expectedOutcome),
    audit: code === "NOT_AUTHORIZED" ? [] : asAudit(record?.audit),
    message: asString(record?.message),
    requestId: asString(record?.requestId),
    idempotent: record?.idempotent === true,
  };
}

function asOptions(value: unknown): DeletedLeadFilterOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record || typeof record.id !== "string" || typeof record.name !== "string") return [];
    return [{ id: record.id, name: record.name }];
  });
}

function asItems(value: unknown): DeletedLeadListItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record) return [];
    if (
      typeof record.leadId !== "string" ||
      typeof record.leadNumber !== "string" ||
      typeof record.displayName !== "string" ||
      typeof record.deletedAt !== "string" ||
      typeof record.institutionId !== "string" ||
      typeof record.institutionName !== "string"
    ) {
      return [];
    }
    return [
      {
        leadId: record.leadId,
        leadNumber: record.leadNumber,
        displayName: record.displayName,
        source: asString(record.source),
        deletedAt: record.deletedAt,
        deletedBy: asString(record.deletedBy),
        deletedByName: asString(record.deletedByName),
        deletionReason: asString(record.deletionReason),
        institutionId: record.institutionId,
        institutionName: record.institutionName,
        code: asCode(record.code),
        campusSupported: false,
      },
    ];
  });
}

const EMPTY_SUMMARY: DeletedLeadTrashSummary = {
  totalDeleted: 0,
  eligible: 0,
  recentlyDeleted: 0,
  restored: 0,
  conflicts: 0,
};

export function parseDeletedLeadTrashList(value: unknown): DeletedLeadTrashList {
  const record = asRecord(value);
  const code = record?.code === "NOT_AUTHORIZED" ? "NOT_AUTHORIZED" : "OK";
  const summary = asRecord(record?.summary);
  return {
    code,
    summary: summary
      ? {
          totalDeleted: asNumber(summary.totalDeleted),
          eligible: asNumber(summary.eligible),
          recentlyDeleted: asNumber(summary.recentlyDeleted),
          restored: asNumber(summary.restored),
          conflicts: asNumber(summary.conflicts),
        }
      : EMPTY_SUMMARY,
    total: asNumber(record?.total),
    limit: asNumber(record?.limit) || 25,
    offset: asNumber(record?.offset),
    items: code === "NOT_AUTHORIZED" ? [] : asItems(record?.items),
    institutions: code === "NOT_AUTHORIZED" ? [] : asOptions(record?.institutions),
    deletedBy: code === "NOT_AUTHORIZED" ? [] : asOptions(record?.deletedBy),
    campusSupported: false,
  };
}
