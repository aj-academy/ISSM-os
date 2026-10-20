"use server";

import { revalidatePath } from "next/cache";
import type {
  DeletionEligibilityEvaluation,
  LegalHoldItem,
  LegalHoldScopeType,
  RetentionPolicyItem,
  RetentionRecordCategory,
  RetentionStartEvent,
} from "@/lib/data-protection/retention-governance";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import {
  activateRetentionPolicy,
  approveLegalHold,
  approveLegalHoldRelease,
  createLegalHold,
  createRetentionPolicyDraft,
  deactivateRetentionPolicy,
  evaluateDeletionEligibility,
  rejectLegalHold,
  rejectLegalHoldRelease,
  requestLegalHoldRelease,
} from "@/server/services/data-protection/retention-governance";
import { assertRetentionGovernanceEnabled } from "@/server/services/data-protection/retention-governance-gate";

const PATH = "/super-admin/data-protection/retention";

function revalidate() {
  revalidatePath(PATH);
}

async function assertRetentionAccess() {
  assertRetentionGovernanceEnabled();
  await requireCanonicalGlobalSuperAdmin();
}

export type RetentionActionResult<T> =
  | { ok: true; result: T }
  | { ok: false; message: string; code?: string };

export async function createRetentionPolicyDraftAction(input: {
  institutionId: string;
  recordCategory: RetentionRecordCategory;
  retentionDurationDays: number;
  retentionStartEvent: RetentionStartEvent;
  applicableStatuses?: string[];
  requiresApproval?: boolean;
  effectiveFrom?: string;
  notes?: string;
  changeReason: string;
}): Promise<RetentionActionResult<RetentionPolicyItem>> {
  try {
    await assertRetentionAccess();
    const result = await createRetentionPolicyDraft(input);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    logger.error("createRetentionPolicyDraftAction failed", { code: safe.code });
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function activateRetentionPolicyAction(
  policyId: string,
  changeReason: string,
): Promise<RetentionActionResult<RetentionPolicyItem>> {
  try {
    await assertRetentionAccess();
    const result = await activateRetentionPolicy(policyId, changeReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function deactivateRetentionPolicyAction(
  policyId: string,
  changeReason: string,
): Promise<RetentionActionResult<RetentionPolicyItem>> {
  try {
    await assertRetentionAccess();
    const result = await deactivateRetentionPolicy(policyId, changeReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function createLegalHoldAction(input: {
  institutionId: string;
  title: string;
  holdReason: string;
  scopeType: LegalHoldScopeType;
  recordCategory?: RetentionRecordCategory | null;
  authorizedOwnerUserId?: string | null;
  reviewAt?: string | null;
  targetRecordIds?: string[];
}): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await createLegalHold(input);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function approveLegalHoldAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await approveLegalHold(holdId, decisionReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function rejectLegalHoldAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await rejectLegalHold(holdId, decisionReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

/** Phase 5C: request release (first control). Hold stays active until approval. */
export async function requestLegalHoldReleaseAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await requestLegalHoldRelease(holdId, decisionReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

/** @deprecated Prefer requestLegalHoldReleaseAction */
export async function releaseLegalHoldAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  return requestLegalHoldReleaseAction(holdId, decisionReason);
}

export async function approveLegalHoldReleaseAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await approveLegalHoldRelease(holdId, decisionReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function rejectLegalHoldReleaseAction(
  holdId: string,
  decisionReason: string,
): Promise<RetentionActionResult<LegalHoldItem>> {
  try {
    await assertRetentionAccess();
    const result = await rejectLegalHoldRelease(holdId, decisionReason);
    revalidate();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function evaluateDeletionEligibilityAction(input: {
  institutionId: string;
  recordCategory: RetentionRecordCategory;
  recordId: string;
  recordStatus?: string | null;
  anchorAt?: string | null;
  deletionRequestStatus?: string | null;
}): Promise<RetentionActionResult<DeletionEligibilityEvaluation>> {
  try {
    await assertRetentionAccess();
    const result = await evaluateDeletionEligibility(input);
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code };
  }
}
