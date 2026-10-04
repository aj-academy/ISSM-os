"use server";

import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { DocumentPortalUploadResult, DocumentPortalView } from "@/lib/admissions/document-upload-portal";
import {
  resolveDocumentPortalByToken,
  uploadDocumentByToken,
} from "@/server/services/admissions/document-upload-portal";

// Public (token holder). No staff session; the bearer token is the credential.

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
};

function failure(error: unknown, label: string): Failure {
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error("Admissions document portal action failed", { label });
  }
  return { ok: false, message: safe.message, code: safe.code };
}

export type DocumentPortalViewActionResult = { ok: true; view: DocumentPortalView } | Failure;

export async function getDocumentPortalAction(token: string): Promise<DocumentPortalViewActionResult> {
  try {
    return { ok: true, view: await resolveDocumentPortalByToken(String(token ?? "")) };
  } catch (error) {
    return failure(error, "getDocumentPortal");
  }
}

export type UploadPortalDocumentActionResult =
  | { ok: true; message: string; result: DocumentPortalUploadResult; view: DocumentPortalView | null }
  | Failure;

/** FormData: `token`, `documentTypeId`, `file`. */
export async function uploadPortalDocumentAction(
  formData: FormData,
): Promise<UploadPortalDocumentActionResult> {
  try {
    const token = String(formData.get("token") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Choose a file to upload.", code: "VALIDATION_ERROR" };
    }
    const result = await uploadDocumentByToken({
      rawToken: token,
      documentTypeId: String(formData.get("documentTypeId") ?? ""),
      file,
    });
    // Return a fresh checklist so the page reflects the new state immediately.
    // Best-effort: the upload already succeeded, so a refresh failure must not mask it.
    const view = await resolveDocumentPortalByToken(token).catch(() => null);
    return { ok: true, message: "Document uploaded.", result, view };
  } catch (error) {
    return failure(error, "uploadPortalDocument");
  }
}
