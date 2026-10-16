"use server";

import { revalidatePath } from "next/cache";
import type {
  DocumentRecoveryListPayload,
  DocumentRestorePreview,
  DocumentRestoreResult,
} from "@/lib/data-protection/document-recovery";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  listDocumentRecovery,
  previewDocumentRestore,
  restoreDocumentRecovery,
  type DocumentRecoveryListQuery,
} from "@/server/services/data-protection/document-recovery";

export type DocumentRecoveryListActionResult =
  | { ok: true; list: DocumentRecoveryListPayload }
  | { ok: false; message: string; code?: string };

export type DocumentRestorePreviewActionResult =
  | { ok: true; preview: DocumentRestorePreview }
  | { ok: false; message: string; code?: string };

export type DocumentRestoreActionResult =
  | { ok: true; result: DocumentRestoreResult }
  | { ok: false; message: string; code?: string };

const DOCUMENTS_PATH = "/super-admin/data-protection/documents";

export async function listDocumentRecoveryAction(
  query: DocumentRecoveryListQuery,
): Promise<DocumentRecoveryListActionResult> {
  try {
    const list = await listDocumentRecovery(query);
    return { ok: true, list };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Document recovery list action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function previewDocumentRestoreAction(
  recoveryId: string,
): Promise<DocumentRestorePreviewActionResult> {
  try {
    const preview = await previewDocumentRestore(recoveryId);
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Document restore preview action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function restoreDocumentRecoveryAction(input: {
  recoveryId: string;
  confirmDocumentId: string;
  correlationId?: string;
}): Promise<DocumentRestoreActionResult> {
  try {
    const result = await restoreDocumentRecovery(input);
    revalidatePath(DOCUMENTS_PATH);
    revalidatePath("/super-admin/data-protection/trash");
    return { ok: true, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Document restore action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}
