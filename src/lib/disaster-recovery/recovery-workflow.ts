/**
 * Phase 6C — Supervised recovery workflow (design + state machine).
 * No automatic production restore. No live button that mutates production.
 */

export const RECOVERY_WORKFLOW_STATUSES = [
  "REQUESTED",
  "REVIEWED",
  "APPROVED",
  "PREPARED",
  "VERIFIED",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;

export type RecoveryWorkflowStatus = (typeof RECOVERY_WORKFLOW_STATUSES)[number];

export type RecoveryWorkflowRecord = {
  id: string;
  status: RecoveryWorkflowStatus;
  scope: string;
  targetEnvironment: "LAB" | "PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED";
  requestedByUserId: string | null;
  reviewedByUserId: string | null;
  approvedByUserId: string | null;
  notes: string[];
  audit: Array<{
    at: string;
    actorUserId: string | null;
    from: RecoveryWorkflowStatus | null;
    to: RecoveryWorkflowStatus;
    reason: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

const ALLOWED: Record<RecoveryWorkflowStatus, readonly RecoveryWorkflowStatus[]> = {
  REQUESTED: ["REVIEWED", "CANCELLED", "FAILED"],
  REVIEWED: ["APPROVED", "CANCELLED", "FAILED"],
  APPROVED: ["PREPARED", "CANCELLED", "FAILED"],
  PREPARED: ["VERIFIED", "CANCELLED", "FAILED"],
  VERIFIED: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransitionRecoveryStatus(
  from: RecoveryWorkflowStatus,
  to: RecoveryWorkflowStatus,
): boolean {
  return ALLOWED[from].includes(to);
}

export function transitionRecoveryStatus(
  from: RecoveryWorkflowStatus,
  to: RecoveryWorkflowStatus,
): RecoveryWorkflowStatus {
  if (!canTransitionRecoveryStatus(from, to)) {
    throw new Error(`RECOVERY_WORKFLOW_CONFLICT: cannot advance ${from} → ${to}`);
  }
  return to;
}

/**
 * Production restore requires an explicit separate authorization token.
 * Lab drills never satisfy this gate.
 */
export function assertProductionRestoreAuthorized(input: {
  confirmToken: string;
  targetEnvironment: string;
  separateAuthorizationId: string | null | undefined;
}): { ok: true } | { ok: false; reason: string } {
  if (input.targetEnvironment !== "PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED") {
    return { ok: true };
  }
  if (input.confirmToken !== "AUTHORIZE_PRODUCTION_RESTORE") {
    return {
      ok: false,
      reason: "Production restore requires confirmToken AUTHORIZE_PRODUCTION_RESTORE.",
    };
  }
  if (!input.separateAuthorizationId || input.separateAuthorizationId.trim().length < 8) {
    return {
      ok: false,
      reason: "Production restore requires a separate authorization id (min 8 chars).",
    };
  }
  return { ok: true };
}

export function createRecoveryRequest(input: {
  id: string;
  scope: string;
  requestedByUserId: string | null;
  now?: Date;
}): RecoveryWorkflowRecord {
  const now = (input.now ?? new Date()).toISOString();
  return {
    id: input.id,
    status: "REQUESTED",
    scope: input.scope,
    targetEnvironment: "LAB",
    requestedByUserId: input.requestedByUserId,
    reviewedByUserId: null,
    approvedByUserId: null,
    notes: [
      "Supervised recovery workflow. No automatic production restore.",
      "UI must not expose a live restore button that mutates production.",
    ],
    audit: [
      {
        at: now,
        actorUserId: input.requestedByUserId,
        from: null,
        to: "REQUESTED",
        reason: "Recovery request created",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function advanceRecoveryWorkflow(
  record: RecoveryWorkflowRecord,
  to: RecoveryWorkflowStatus,
  input: {
    actorUserId: string | null;
    reason: string;
    now?: Date;
  },
): RecoveryWorkflowRecord {
  const next = transitionRecoveryStatus(record.status, to);
  const at = (input.now ?? new Date()).toISOString();
  const updated: RecoveryWorkflowRecord = {
    ...record,
    status: next,
    updatedAt: at,
    audit: [
      ...record.audit,
      {
        at,
        actorUserId: input.actorUserId,
        from: record.status,
        to: next,
        reason: input.reason.slice(0, 500),
      },
    ],
  };
  if (next === "REVIEWED") updated.reviewedByUserId = input.actorUserId;
  if (next === "APPROVED") updated.approvedByUserId = input.actorUserId;
  return updated;
}
