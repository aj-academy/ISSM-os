"use server";

import { revalidatePath } from "next/cache";
import {
  deletionRequestCodeLabel,
  type DeletionBatchDetail,
  type DeletionBatchMutationResult,
  type DeletionRequestMutationResult,
  type DeletionRequestPreview,
  type StaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import {
  approveDeletionRequest,
  cancelDeletionRequest,
  createDeletionRequest,
  createDeletionRequestBatch,
  decideDeletionRequestBatch,
  getDeletionRequestBatch,
  listDeletedLeadsForDateGroup,
  previewDeletionRequest,
  rejectDeletionRequest,
} from "@/server/services/data-protection/deletion-requests";

export type DeletionRequestActionResult =
  | { ok: true; result: DeletionRequestMutationResult }
  | { ok: false; message: string; code?: string };

export type DeletionRequestPreviewActionResult =
  | { ok: true; preview: DeletionRequestPreview }
  | { ok: false; message: string; code?: string };

export type DeletionBatchActionResult =
  | { ok: true; result: DeletionBatchMutationResult }
  | { ok: false; message: string; code?: string };

export type DeletionBatchDetailActionResult =
  | { ok: true; detail: DeletionBatchDetail }
  | { ok: false; message: string; code?: string };

export type DeletedLeadsForDateGroupActionResult =
  | { ok: true; leads: StaffDeletedLeadList }
  | { ok: false; message: string; code?: string };

const REQUESTS_PATH = "/super-admin/data-protection/requests";
const STAFF_PATH = "/admissions/deletion-requests";

function revalidateDeletionRequestPaths() {
  revalidatePath(REQUESTS_PATH);
  revalidatePath(STAFF_PATH);
  revalidatePath("/super-admin/data-protection/trash");
}

export async function previewDeletionRequestAction(
  requestId: string,
): Promise<DeletionRequestPreviewActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const preview = await previewDeletionRequest(requestId);
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request preview action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function createDeletionRequestAction(input: {
  leadId: string;
  reason: string;
  clientRequestId: string;
}): Promise<DeletionRequestActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await createDeletionRequest(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request create action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function approveDeletionRequestAction(input: {
  requestId: string;
  decisionReason: string;
  confirmReference: string;
  clientRequestId: string;
}): Promise<DeletionRequestActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await approveDeletionRequest(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request approve action failed");
    }
    return {
      ok: false,
      message: safe.message || deletionRequestCodeLabel("UNAVAILABLE"),
      code: safe.code,
    };
  }
}

export async function rejectDeletionRequestAction(input: {
  requestId: string;
  decisionReason: string;
  clientRequestId: string;
}): Promise<DeletionRequestActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await rejectDeletionRequest(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request reject action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function cancelDeletionRequestAction(input: {
  requestId: string;
  clientRequestId: string;
}): Promise<DeletionRequestActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await cancelDeletionRequest(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request cancel action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function listDeletedLeadsForDateGroupAction(input: {
  archivedDate: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<DeletedLeadsForDateGroupActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const leads = await listDeletedLeadsForDateGroup(input);
    return { ok: true, leads };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deleted leads for date group action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function createDeletionRequestBatchAction(input: {
  leadIds: string[];
  reason: string;
  clientRequestId: string;
}): Promise<DeletionBatchActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await createDeletionRequestBatch(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request batch create action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function getDeletionRequestBatchAction(
  batchId: string,
): Promise<DeletionBatchDetailActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const detail = await getDeletionRequestBatch(batchId);
    return { ok: true, detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request batch detail action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function decideDeletionRequestBatchAction(input: {
  batchId: string;
  decision: "APPROVE" | "REJECT";
  requestIds?: string[];
  decisionReason: string;
  confirmBatchReference?: string;
  clientRequestId: string;
}): Promise<DeletionBatchActionResult> {
  try {
    await requireGlobalSuperAdmin();
    const result = await decideDeletionRequestBatch(input);
    revalidateDeletionRequestPaths();
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Deletion request batch decide action failed");
    }
    return {
      ok: false,
      message: safe.message || deletionRequestCodeLabel("UNAVAILABLE"),
      code: safe.code,
    };
  }
}
