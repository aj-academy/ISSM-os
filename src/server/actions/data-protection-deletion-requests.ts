"use server";

import { revalidatePath } from "next/cache";
import {
  deletionRequestCodeLabel,
  type DeletionRequestMutationResult,
  type DeletionRequestPreview,
} from "@/lib/data-protection/deletion-requests";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  approveDeletionRequest,
  cancelDeletionRequest,
  createDeletionRequest,
  previewDeletionRequest,
  rejectDeletionRequest,
} from "@/server/services/data-protection/deletion-requests";

export type DeletionRequestActionResult =
  | { ok: true; result: DeletionRequestMutationResult }
  | { ok: false; message: string; code?: string };

export type DeletionRequestPreviewActionResult =
  | { ok: true; preview: DeletionRequestPreview }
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
