/**
 * Phase 5A — Data Retention & Legal Hold governance (client-safe).
 * Draft defaults are not legal advice; require owner/legal approval before activation.
 * Physical purge is never authorized by this module.
 */

export const RETENTION_RECORD_CATEGORIES = [
  "ADMISSIONS_LEAD",
  "ADMISSIONS_APPLICATION",
  "ADMISSIONS_DOCUMENT",
  "STUDENT_RECORD",
  "ACADEMIC_RECORD",
  "PLACEMENT_RECORD",
  "DELETION_REQUEST",
] as const;

export type RetentionRecordCategory = (typeof RETENTION_RECORD_CATEGORIES)[number];

export const RETENTION_START_EVENTS = [
  "CREATED_AT",
  "DELETED_AT",
  "CLOSED_AT",
  "GRADUATION_AT",
  "LAST_ACTIVITY_AT",
  "CUSTOM_EVENT",
] as const;

export type RetentionStartEvent = (typeof RETENTION_START_EVENTS)[number];

export const RETENTION_POLICY_STATUSES = ["DRAFT", "ACTIVE", "INACTIVE", "SUPERSEDED"] as const;
export type RetentionPolicyStatus = (typeof RETENTION_POLICY_STATUSES)[number];

export const LEGAL_HOLD_STATUSES = [
  "PENDING_APPROVAL",
  "ACTIVE",
  "PENDING_RELEASE",
  "REJECTED",
  "RELEASED",
  "CANCELLED",
] as const;
export type LegalHoldStatus = (typeof LEGAL_HOLD_STATUSES)[number];

export const LEGAL_HOLD_SCOPE_TYPES = ["INSTITUTION", "RECORD_CATEGORY", "RECORD_IDS"] as const;
export type LegalHoldScopeType = (typeof LEGAL_HOLD_SCOPE_TYPES)[number];

export const DELETION_ELIGIBILITY_RESULTS = ["ELIGIBLE", "BLOCKED", "REVIEW_REQUIRED"] as const;
export type DeletionEligibilityResult = (typeof DELETION_ELIGIBILITY_RESULTS)[number];

/**
 * Configurable draft defaults for owner/legal review — not mandatory legal periods.
 * Never auto-activated by migrations.
 */
export const RETENTION_DRAFT_DEFAULTS: ReadonlyArray<{
  recordCategory: RetentionRecordCategory;
  retentionDurationDays: number;
  retentionStartEvent: RetentionStartEvent;
  requiresApproval: boolean;
  notes: string;
}> = [
  {
    recordCategory: "ADMISSIONS_LEAD",
    retentionDurationDays: 2555,
    retentionStartEvent: "DELETED_AT",
    requiresApproval: true,
    notes: "Draft default (~7 years from soft-delete). Requires legal/owner approval.",
  },
  {
    recordCategory: "ADMISSIONS_APPLICATION",
    retentionDurationDays: 2555,
    retentionStartEvent: "CLOSED_AT",
    requiresApproval: true,
    notes: "Draft default for closed applications. Requires legal/owner approval.",
  },
  {
    recordCategory: "ADMISSIONS_DOCUMENT",
    retentionDurationDays: 2555,
    retentionStartEvent: "CREATED_AT",
    requiresApproval: true,
    notes: "Draft default for admissions OTHER documents. Requires legal/owner approval.",
  },
  {
    recordCategory: "STUDENT_RECORD",
    retentionDurationDays: 3650,
    retentionStartEvent: "GRADUATION_AT",
    requiresApproval: true,
    notes: "Protected category — eligibility engine blocks purge regardless of timer.",
  },
  {
    recordCategory: "ACADEMIC_RECORD",
    retentionDurationDays: 3650,
    retentionStartEvent: "LAST_ACTIVITY_AT",
    requiresApproval: true,
    notes: "Draft default for academic artefacts. Requires legal/owner approval.",
  },
  {
    recordCategory: "PLACEMENT_RECORD",
    retentionDurationDays: 1825,
    retentionStartEvent: "CLOSED_AT",
    requiresApproval: true,
    notes: "Draft default for placement artefacts. Requires legal/owner approval.",
  },
  {
    recordCategory: "DELETION_REQUEST",
    retentionDurationDays: 3650,
    retentionStartEvent: "CREATED_AT",
    requiresApproval: true,
    notes: "Governance artefacts retained for audit. Protected from purge in Phase 5A; requires approval.",
  },
];

export type RetentionPolicyItem = {
  id: string;
  institutionId: string;
  institutionName: string;
  recordCategory: RetentionRecordCategory;
  retentionDurationDays: number;
  retentionStartEvent: RetentionStartEvent;
  applicableStatuses: string[];
  policyStatus: RetentionPolicyStatus;
  isActive: boolean;
  effectiveFrom: string;
  policyVersion: number;
  requiresApproval: boolean;
  legalHoldBlocksEligibility: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LegalHoldItem = {
  id: string;
  holdReference: string;
  institutionId: string;
  institutionName: string;
  title: string;
  holdReason: string;
  scopeType: LegalHoldScopeType;
  recordCategory: RetentionRecordCategory | null;
  status: LegalHoldStatus;
  authorizedOwnerUserId: string;
  requestedByUserId: string;
  releaseRequestedByUserId: string | null;
  startAt: string | null;
  reviewAt: string | null;
  releasedAt: string | null;
  createdAt: string;
  targetRecordIds: string[];
};

export type DeletionEligibilityEvaluation = {
  result: DeletionEligibilityResult;
  reason: string;
  reasons: string[];
  institutionId: string;
  recordCategory: string;
  recordId: string;
  activeLegalHoldCount: number;
  policyId: string | null;
  policyVersion: number | null;
  retentionExpiresAt: string | null;
  requiresApproval: boolean;
  restoreCapable: boolean;
  physicalPurgeAuthorized: false;
};

export function isRetentionRecordCategory(value: string): value is RetentionRecordCategory {
  return (RETENTION_RECORD_CATEGORIES as readonly string[]).includes(value);
}

export function isLegalHoldScopeType(value: string): value is LegalHoldScopeType {
  return (LEGAL_HOLD_SCOPE_TYPES as readonly string[]).includes(value);
}

export function isDeletionEligibilityResult(value: string): value is DeletionEligibilityResult {
  return (DELETION_ELIGIBILITY_RESULTS as readonly string[]).includes(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function parseRetentionPolicyList(payload: unknown): {
  code: string;
  items: RetentionPolicyItem[];
} {
  const root = asRecord(payload) ?? {};
  const itemsRaw = Array.isArray(root.items) ? root.items : [];
  const items: RetentionPolicyItem[] = [];
  for (const raw of itemsRaw) {
    const row = asRecord(raw);
    if (!row) continue;
    const category = asString(row.record_category) ?? asString(row.recordCategory);
    const status = asString(row.policy_status) ?? asString(row.policyStatus);
    const startEvent = asString(row.retention_start_event) ?? asString(row.retentionStartEvent);
    if (!category || !isRetentionRecordCategory(category)) continue;
    if (!status || !(RETENTION_POLICY_STATUSES as readonly string[]).includes(status)) continue;
    if (!startEvent || !(RETENTION_START_EVENTS as readonly string[]).includes(startEvent)) continue;
    const id = asString(row.id);
    const institutionId = asString(row.institution_id) ?? asString(row.institutionId);
    if (!id || !institutionId) continue;
    items.push({
      id,
      institutionId,
      institutionName: asString(row.institution_name) ?? asString(row.institutionName) ?? "",
      recordCategory: category,
      retentionDurationDays:
        asNumber(row.retention_duration_days) ?? asNumber(row.retentionDurationDays) ?? 0,
      retentionStartEvent: startEvent as RetentionStartEvent,
      applicableStatuses: asStringArray(row.applicable_statuses ?? row.applicableStatuses),
      policyStatus: status as RetentionPolicyStatus,
      isActive: asBool(row.is_active ?? row.isActive),
      effectiveFrom: asString(row.effective_from) ?? asString(row.effectiveFrom) ?? "",
      policyVersion: asNumber(row.policy_version) ?? asNumber(row.policyVersion) ?? 1,
      requiresApproval: asBool(row.requires_approval ?? row.requiresApproval ?? true),
      legalHoldBlocksEligibility: asBool(
        row.legal_hold_blocks_eligibility ?? row.legalHoldBlocksEligibility ?? true,
      ),
      notes: asString(row.notes),
      createdAt: asString(row.created_at) ?? asString(row.createdAt) ?? "",
      updatedAt: asString(row.updated_at) ?? asString(row.updatedAt) ?? "",
    });
  }
  return { code: asString(root.code) ?? "OK", items };
}

export function parseLegalHoldList(payload: unknown): { code: string; items: LegalHoldItem[] } {
  const root = asRecord(payload) ?? {};
  const itemsRaw = Array.isArray(root.items) ? root.items : [];
  const items: LegalHoldItem[] = [];
  for (const raw of itemsRaw) {
    const row = asRecord(raw);
    if (!row) continue;
    const id = asString(row.id);
    const holdReference = asString(row.hold_reference) ?? asString(row.holdReference);
    const institutionId = asString(row.institution_id) ?? asString(row.institutionId);
    const scopeType = asString(row.scope_type) ?? asString(row.scopeType);
    const status = asString(row.status);
    if (!id || !holdReference || !institutionId || !scopeType || !status) continue;
    if (!isLegalHoldScopeType(scopeType)) continue;
    if (!(LEGAL_HOLD_STATUSES as readonly string[]).includes(status)) continue;
    const categoryRaw = asString(row.record_category) ?? asString(row.recordCategory);
    const category =
      categoryRaw && isRetentionRecordCategory(categoryRaw) ? categoryRaw : null;
    items.push({
      id,
      holdReference,
      institutionId,
      institutionName: asString(row.institution_name) ?? asString(row.institutionName) ?? "",
      title: asString(row.title) ?? "",
      holdReason: asString(row.hold_reason) ?? asString(row.holdReason) ?? "",
      scopeType,
      recordCategory: category,
      status: status as LegalHoldStatus,
      authorizedOwnerUserId:
        asString(row.authorized_owner_user_id) ?? asString(row.authorizedOwnerUserId) ?? "",
      requestedByUserId:
        asString(row.requested_by_user_id) ?? asString(row.requestedByUserId) ?? "",
      releaseRequestedByUserId:
        asString(row.release_requested_by_user_id) ??
        asString(row.releaseRequestedByUserId),
      startAt: asString(row.start_at) ?? asString(row.startAt),
      reviewAt: asString(row.review_at) ?? asString(row.reviewAt),
      releasedAt: asString(row.released_at) ?? asString(row.releasedAt),
      createdAt: asString(row.created_at) ?? asString(row.createdAt) ?? "",
      targetRecordIds: asStringArray(row.target_record_ids ?? row.targetRecordIds),
    });
  }
  return { code: asString(root.code) ?? "OK", items };
}

export function parseDeletionEligibilityEvaluation(
  payload: unknown,
): DeletionEligibilityEvaluation | null {
  const root = asRecord(payload);
  if (!root) return null;
  const result = asString(root.result);
  if (!result || !isDeletionEligibilityResult(result)) return null;
  return {
    result,
    reason: asString(root.reason) ?? "No reason provided.",
    reasons: asStringArray(root.reasons),
    institutionId: asString(root.institutionId) ?? asString(root.institution_id) ?? "",
    recordCategory: asString(root.recordCategory) ?? asString(root.record_category) ?? "",
    recordId: asString(root.recordId) ?? asString(root.record_id) ?? "",
    activeLegalHoldCount:
      asNumber(root.activeLegalHoldCount) ?? asNumber(root.active_legal_hold_count) ?? 0,
    policyId: asString(root.policyId) ?? asString(root.policy_id),
    policyVersion: asNumber(root.policyVersion) ?? asNumber(root.policy_version),
    retentionExpiresAt:
      asString(root.retentionExpiresAt) ?? asString(root.retention_expires_at),
    requiresApproval: asBool(root.requiresApproval ?? root.requires_approval ?? true),
    restoreCapable: asBool(root.restoreCapable ?? root.restore_capable),
    physicalPurgeAuthorized: false,
  };
}

export function retentionCategoryLabel(category: RetentionRecordCategory): string {
  switch (category) {
    case "ADMISSIONS_LEAD":
      return "Admissions leads";
    case "ADMISSIONS_APPLICATION":
      return "Admissions applications";
    case "ADMISSIONS_DOCUMENT":
      return "Admissions documents";
    case "STUDENT_RECORD":
      return "Student records";
    case "ACADEMIC_RECORD":
      return "Academic records";
    case "PLACEMENT_RECORD":
      return "Placement records";
    case "DELETION_REQUEST":
      return "Deletion requests";
    default:
      return category;
  }
}
