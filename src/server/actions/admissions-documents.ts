"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createDocumentRequirement,
  setDocumentRequirementStatus,
  updateDocumentRequirement,
} from "@/server/services/admissions/document-requirements";
import {
  createDocumentType,
  setDocumentTypeStatus,
  updateDocumentType,
} from "@/server/services/admissions/document-types";
import {
  getSecureDocumentUrl,
  markApplicationDocumentUnderReview,
  quarantineAdmissionApplicationDocument,
  rejectApplicationDocument,
  uploadApplicationDocument,
  verifyApplicationDocument,
} from "@/server/services/admissions/application-documents";

import { requestApplicationDocuments } from "@/server/services/admissions/document-requests";

export type AdmissionsDocumentsActionResult =
  | { ok: true; message: string; id?: string; url?: string; fileName?: string; mimeType?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsDocumentsActionResult> {
  try {
    const result = await work();
    for (const path of paths) {
      revalidatePath(path);
    }
    revalidatePath("/admissions/settings");
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions documents action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createDocumentTypeAction(formData: FormData) {
  return run("Document type created.", () =>
    createDocumentType(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateDocumentTypeAction(formData: FormData) {
  return run("Document type updated.", () =>
    updateDocumentType(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setDocumentTypeStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(status === "INACTIVE" ? "Document type deactivated." : "Document type activated.", () =>
    setDocumentTypeStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function createDocumentRequirementAction(formData: FormData) {
  const offeringId = String(formData.get("admissionProgramOfferingId") ?? "");
  return run(
    "Document requirement saved.",
    () =>
      createDocumentRequirement(formObject(formData), String(formData.get("institutionId") ?? "")),
    offeringId ? [`/admissions/settings`] : [],
  );
}

export async function updateDocumentRequirementAction(formData: FormData) {
  return run("Document requirement updated.", () =>
    updateDocumentRequirement(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setDocumentRequirementStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(
    status === "INACTIVE" ? "Requirement deactivated." : "Requirement activated.",
    () =>
      setDocumentRequirementStatus(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
  );
}

export async function uploadApplicationDocumentAction(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "Document uploaded.",
    () => uploadApplicationDocument(formData, String(formData.get("institutionId") ?? "")),
    applicationId ? [`/admissions/applications/${applicationId}`] : [],
  );
}

export async function verifyApplicationDocumentAction(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "Document verified.",
    () =>
      verifyApplicationDocument(formObject(formData), String(formData.get("institutionId") ?? "")),
    applicationId ? [`/admissions/applications/${applicationId}`] : [],
  );
}

export async function rejectApplicationDocumentAction(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "Document rejected — resubmission required.",
    () =>
      rejectApplicationDocument(formObject(formData), String(formData.get("institutionId") ?? "")),
    applicationId ? [`/admissions/applications/${applicationId}`] : [],
  );
}

/**
 * Staff "remove" for Admissions OTHER documents: quarantines (soft-hides) the document.
 * The original Storage object is retained; recovery is by Global Super Admin only.
 */
export async function quarantineApplicationDocumentAction(
  formData: FormData,
): Promise<AdmissionsDocumentsActionResult> {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "Document removed from the application. It is retained in quarantine.",
    () =>
      quarantineAdmissionApplicationDocument({
        documentId: String(formData.get("documentId") ?? ""),
        reason: String(formData.get("reason") ?? ""),
        idempotencyKey: String(formData.get("idempotencyKey") ?? ""),
        correlationId: String(formData.get("correlationId") ?? "") || undefined,
      }),
    [
      ...(applicationId ? [`/admissions/applications/${applicationId}`] : []),
      "/super-admin/data-protection/documents",
    ],
  );
}

export async function markDocumentUnderReviewAction(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "Document marked under review.",
    () =>
      markApplicationDocumentUnderReview(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    applicationId ? [`/admissions/applications/${applicationId}`] : [],
  );
}

export async function requestApplicationDocumentsAction(
  formData: FormData,
): Promise<AdmissionsDocumentsActionResult> {
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    const result = await requestApplicationDocuments({
      applicationId,
      documentTypeIds: formData
        .getAll("documentTypeId")
        .map((value) => String(value))
        .filter(Boolean),
    });
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    return { ok: true, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions document request failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function getSecureDocumentUrlAction(formData: FormData) {
  try {
    const documentId = String(formData.get("documentId") ?? "");
    const result = await getSecureDocumentUrl(documentId);
    return {
      ok: true as const,
      message: "Secure link ready.",
      url: result.url,
      fileName: result.fileName,
      mimeType: result.mimeType,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions secure document URL failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
