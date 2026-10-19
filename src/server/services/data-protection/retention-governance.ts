import "server-only";

import {
  parseGovernanceReport,
  type GovernanceReport,
} from "@/lib/data-protection/governance-report";
import {
  parseDeletionEligibilityEvaluation,
  parseLegalHoldList,
  parseRetentionPolicyList,
  type DeletionEligibilityEvaluation,
  type LegalHoldItem,
  type LegalHoldScopeType,
  type RetentionPolicyItem,
  type RetentionRecordCategory,
  type RetentionStartEvent,
} from "@/lib/data-protection/retention-governance";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { assertRetentionGovernanceEnabled } from "@/server/services/data-protection/retention-governance-gate";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function requireRetentionGovernanceAccess() {
  assertRetentionGovernanceEnabled();
  await requireCanonicalGlobalSuperAdmin();
}

function mapRpcError(error: { message?: string | null; code?: string | null }, context: string): never {
  const message = error.message ?? "";
  if (message.includes("retention governance mutations disabled")) {
    throw new AppError(
      "FORBIDDEN",
      "Retention governance mutations are disabled until the database latch is enabled.",
    );
  }
  if (message.includes("DATA_PROTECTION_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("DATA_PROTECTION_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Record was not found.");
  }
  if (message.includes("DATA_PROTECTION_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*DATA_PROTECTION_VALIDATION:\s*/i, "") || "Invalid input.",
    );
  }
  if (message.includes("DATA_PROTECTION_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      message.replace(/^.*DATA_PROTECTION_CONFLICT:\s*/i, "") || "Conflict.",
    );
  }
  if (error.code === "PGRST202" || error.code === "42883") {
    throw new AppError(
      "INTERNAL_ERROR",
      "Retention governance is not available until the Phase 5A migration is applied.",
    );
  }
  logger.error(`${context} failed`, { code: error.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

export async function listGovernanceInstitutions(): Promise<Array<{ id: string; name: string }>> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_data_protection_governance_institutions");
  if (error) {
    // Older DBs may not have this helper yet; callers fall back to other sources.
    if (error.code === "PGRST202" || error.code === "42883") return [];
    mapRpcError(error, "listGovernanceInstitutions");
  }
  const payload = data as { items?: Array<{ id?: unknown; name?: unknown }> } | null;
  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items
    .map((row) => ({
      id: String(row.id ?? ""),
      name: String(row.name ?? row.id ?? ""),
    }))
    .filter((row) => row.id.length > 0);
}

export async function listRetentionPolicies(input?: {
  institutionId?: string | null;
  includeInactive?: boolean;
}): Promise<RetentionPolicyItem[]> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_data_protection_retention_policies", {
    p_institution_id: input?.institutionId || null,
    p_include_inactive: input?.includeInactive ?? true,
  });
  if (error) mapRpcError(error, "listRetentionPolicies");
  return parseRetentionPolicyList(data).items;
}

export async function createRetentionPolicyDraft(input: {
  institutionId: string;
  recordCategory: RetentionRecordCategory;
  retentionDurationDays: number;
  retentionStartEvent: RetentionStartEvent;
  applicableStatuses?: string[];
  requiresApproval?: boolean;
  effectiveFrom?: string;
  notes?: string;
  changeReason: string;
}): Promise<RetentionPolicyItem> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_data_protection_retention_policy_draft", {
    p_institution_id: input.institutionId,
    p_record_category: input.recordCategory,
    p_retention_duration_days: input.retentionDurationDays,
    p_retention_start_event: input.retentionStartEvent,
    p_applicable_statuses: input.applicableStatuses ?? [],
    p_requires_approval: input.requiresApproval ?? true,
    p_effective_from: input.effectiveFrom || null,
    p_notes: input.notes || null,
    p_change_reason: input.changeReason,
  });
  if (error) mapRpcError(error, "createRetentionPolicyDraft");
  const policy = parseRetentionPolicyList({
    code: "OK",
    items: [(data as { policy?: unknown })?.policy ?? data],
  }).items[0];
  if (!policy) throw new AppError("INTERNAL_ERROR");
  return policy;
}

export async function activateRetentionPolicy(policyId: string, changeReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("activate_data_protection_retention_policy", {
    p_policy_id: policyId,
    p_change_reason: changeReason,
  });
  if (error) mapRpcError(error, "activateRetentionPolicy");
  const policy = parseRetentionPolicyList({
    code: "OK",
    items: [(data as { policy?: unknown })?.policy ?? data],
  }).items[0];
  if (!policy) throw new AppError("INTERNAL_ERROR");
  return policy;
}

export async function deactivateRetentionPolicy(policyId: string, changeReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("deactivate_data_protection_retention_policy", {
    p_policy_id: policyId,
    p_change_reason: changeReason,
  });
  if (error) mapRpcError(error, "deactivateRetentionPolicy");
  const policy = parseRetentionPolicyList({
    code: "OK",
    items: [(data as { policy?: unknown })?.policy ?? data],
  }).items[0];
  if (!policy) throw new AppError("INTERNAL_ERROR");
  return policy;
}

export async function listLegalHolds(input?: {
  institutionId?: string | null;
  status?: string | null;
}): Promise<LegalHoldItem[]> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_data_protection_legal_holds", {
    p_institution_id: input?.institutionId || null,
    p_status: input?.status || null,
  });
  if (error) mapRpcError(error, "listLegalHolds");
  return parseLegalHoldList(data).items;
}

export async function createLegalHold(input: {
  institutionId: string;
  title: string;
  holdReason: string;
  scopeType: LegalHoldScopeType;
  recordCategory?: RetentionRecordCategory | null;
  authorizedOwnerUserId?: string | null;
  reviewAt?: string | null;
  targetRecordIds?: string[];
}): Promise<LegalHoldItem> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_data_protection_legal_hold", {
    p_institution_id: input.institutionId,
    p_title: input.title,
    p_hold_reason: input.holdReason,
    p_scope_type: input.scopeType,
    p_record_category: input.recordCategory || null,
    p_authorized_owner_user_id: input.authorizedOwnerUserId || null,
    p_review_at: input.reviewAt || null,
    p_target_record_ids: input.targetRecordIds ?? [],
  });
  if (error) mapRpcError(error, "createLegalHold");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

export async function approveLegalHold(holdId: string, decisionReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("approve_data_protection_legal_hold", {
    p_hold_id: holdId,
    p_decision_reason: decisionReason,
  });
  if (error) mapRpcError(error, "approveLegalHold");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

export async function rejectLegalHold(holdId: string, decisionReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("reject_data_protection_legal_hold", {
    p_hold_id: holdId,
    p_decision_reason: decisionReason,
  });
  if (error) mapRpcError(error, "rejectLegalHold");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

/** Phase 5C: request release only — hold stays protective until independent approval. */
export async function requestLegalHoldRelease(holdId: string, decisionReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("request_data_protection_legal_hold_release", {
    p_hold_id: holdId,
    p_decision_reason: decisionReason,
  });
  if (error) mapRpcError(error, "requestLegalHoldRelease");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

/** @deprecated Prefer requestLegalHoldRelease — legacy RPC now aliases to request-only. */
export async function releaseLegalHold(holdId: string, decisionReason: string) {
  return requestLegalHoldRelease(holdId, decisionReason);
}

export async function approveLegalHoldRelease(holdId: string, decisionReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("approve_data_protection_legal_hold_release", {
    p_hold_id: holdId,
    p_decision_reason: decisionReason,
  });
  if (error) mapRpcError(error, "approveLegalHoldRelease");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

export async function rejectLegalHoldRelease(holdId: string, decisionReason: string) {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("reject_data_protection_legal_hold_release", {
    p_hold_id: holdId,
    p_decision_reason: decisionReason,
  });
  if (error) mapRpcError(error, "rejectLegalHoldRelease");
  const hold = parseLegalHoldList({
    code: "OK",
    items: [(data as { hold?: unknown })?.hold ?? data],
  }).items[0];
  if (!hold) throw new AppError("INTERNAL_ERROR");
  return hold;
}

/** Read-only eligibility evaluation. Never deletes. Never authorizes purge. */
export async function evaluateDeletionEligibility(input: {
  institutionId: string;
  recordCategory: RetentionRecordCategory;
  recordId: string;
  recordStatus?: string | null;
  anchorAt?: string | null;
  deletionRequestStatus?: string | null;
}): Promise<DeletionEligibilityEvaluation> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("evaluate_data_protection_deletion_eligibility", {
    p_institution_id: input.institutionId,
    p_record_category: input.recordCategory,
    p_record_id: input.recordId,
    p_record_status: input.recordStatus || null,
    p_anchor_at: input.anchorAt || null,
    p_deletion_request_status: input.deletionRequestStatus || null,
  });
  if (error) mapRpcError(error, "evaluateDeletionEligibility");
  const parsed = parseDeletionEligibilityEvaluation(data);
  if (!parsed) throw new AppError("INTERNAL_ERROR");
  return parsed;
}

/** Phase 5B institution-scoped governance aggregates. Never deletes. */
export async function listGovernanceReport(input?: {
  institutionId?: string | null;
}): Promise<GovernanceReport> {
  requireConfigured();
  await requireRetentionGovernanceAccess();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_data_protection_governance_report", {
    p_institution_id: input?.institutionId || null,
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      return parseGovernanceReport({
        code: "UNAVAILABLE",
        message: "Governance reporting requires the Phase 5B migration.",
      });
    }
    mapRpcError(error, "listGovernanceReport");
  }
  return parseGovernanceReport(data);
}
