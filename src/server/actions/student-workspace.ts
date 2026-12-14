"use server";

import { revalidatePath } from "next/cache";
import { isLocalDemoRecordId } from "@/lib/academic/local-demo";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { ADMIN_DOCUMENTS_PATH } from "@/lib/academic/documents-ui";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { getAcademicDocumentSubmissionSignedUrl } from "@/server/services/academic-document-compliance/submissions";
import {
  getAcademicDocumentsService,
  uploadAcademicDocument,
} from "@/server/services/academic-documents/service";
import {
  createInitialEnrolment,
  progressStudentEnrolment,
} from "@/server/services/academic-mapping/enrolments";
import {
  loadStudentCompleteRecord,
  loadStudentEditContext,
  loadStudentProfileOverview,
  loadStudentProfileSection,
  replaceStudentAcademicDocument,
} from "@/server/services/student-management/student-workspace";
import type { AcademicDocumentUploadInput } from "@/types/academic-documents";
import type {
  StudentCompleteRecord,
  StudentEditContext,
  StudentProfileLazySection,
} from "@/types/student-workspace";

export type StudentActionLoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string };

export type StudentMutationActionResult =
  | { ok: true; message: string; context?: StudentEditContext }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function revalidateStudentRoutes(studentId: string) {
  revalidatePath("/academics/admin/students");
  revalidatePath(`/academics/admin/students/${studentId}`);
  revalidatePath(`/academics/admin/students/${studentId}/academic`);
  revalidatePath(ADMIN_DOCUMENTS_PATH);
}

export async function loadStudentCompleteRecordAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentCompleteRecord>> {
  try {
    const data = await loadStudentCompleteRecord(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile." };
  }
}

/** Fast modal open path — essential profile only (no attendance/marks/docs/admissions/placements). */
export async function loadStudentProfileOverviewAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentCompleteRecord>> {
  try {
    const data = await loadStudentProfileOverview(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile." };
  }
}

export async function loadStudentProfileSectionAction(
  studentId: string,
  section: StudentProfileLazySection,
): Promise<StudentActionLoadResult<Partial<StudentCompleteRecord>>> {
  try {
    const data = await loadStudentProfileSection(studentId, section);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile section." };
  }
}

export async function loadStudentEditContextAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentEditContext>> {
  try {
    const data = await loadStudentEditContext(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student editor." };
  }
}

export async function saveStudentAcademicPlacementAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  const studentProfileId = String(formData.get("studentProfileId") ?? "");
  const mode = String(formData.get("mode") ?? "assign");
  const payload = Object.fromEntries(formData.entries());

  try {
    if (mode === "progress") {
      await progressStudentEnrolment(payload);
    } else {
      await createInitialEnrolment(payload);
    }
    revalidateStudentRoutes(studentProfileId);
    const context = await loadStudentEditContext(studentProfileId);
    return {
      ok: true,
      message:
        mode === "progress"
          ? "Academic placement updated and previous enrolment preserved in history."
          : "Academic placement assigned successfully.",
      context,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Save student academic placement failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function uploadStudentDocumentInEditorAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  try {
    await requireAcademicAdmin();
    const studentId = String(formData.get("ownerProfileId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Select a PDF, JPEG, or PNG file to upload." };
    }
    const input: AcademicDocumentUploadInput = {
      ownerType: "STUDENT",
      ownerProfileId: studentId,
      category: String(formData.get("category") || "") as AcademicDocumentUploadInput["category"],
      title: String(formData.get("title") || ""),
      description: String(formData.get("description") || "") || null,
      fileName: file.name,
      mimeType: file.type || String(formData.get("mimeType") || ""),
      byteSize: file.size,
    };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await uploadAcademicDocument(input, bytes);
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document uploaded successfully.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function replaceStudentDocumentInEditorAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  try {
    const studentId = String(formData.get("ownerProfileId") ?? "");
    const previousDocumentId = String(formData.get("previousDocumentId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Select a replacement PDF, JPEG, or PNG file." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await replaceStudentAcademicDocument({
      studentProfileId: studentId,
      previousDocumentId,
      category: String(formData.get("category") || "") as AcademicDocumentUploadInput["category"],
      title: String(formData.get("title") || ""),
      description: String(formData.get("description") || "") || null,
      fileName: file.name,
      mimeType: file.type || String(formData.get("mimeType") || ""),
      byteSize: file.size,
      bytes,
    });
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document replaced successfully.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function archiveStudentDocumentInEditorAction(
  studentId: string,
  documentId: string,
): Promise<StudentMutationActionResult> {
  try {
    await requireAcademicAdmin();
    if (isLocalDemoRecordId(documentId)) {
      return { ok: false, message: "Demo rows are display-only." };
    }
    const service = getAcademicDocumentsService();
    const result = await service.archiveDocument("ACADEMIC_ADMIN", documentId);
    if (!result.ok) return { ok: false, message: result.message };
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document removed from active records.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function getStudentDocumentSignedUrlAction(documentId: string) {
  try {
    await requireAcademicAdmin();
    if (isLocalDemoRecordId(documentId)) {
      return { ok: false as const, message: "Demo rows have no storage file." };
    }
    const service = getAcademicDocumentsService();
    const result = await service.getDownloadUrl("ACADEMIC_ADMIN", documentId);
    if (!result.ok) return { ok: false as const, message: result.message };
    return {
      ok: true as const,
      url: result.data.url,
      expiresInSeconds: result.data.expiresInSeconds,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

export async function getStudentComplianceSubmissionSignedUrlAction(submissionId: string) {
  try {
    await requireAcademicAdmin();
    const result = await getAcademicDocumentSubmissionSignedUrl("ACADEMIC_ADMIN", submissionId);
    if (!result.ok) return { ok: false as const, message: result.message };
    return {
      ok: true as const,
      url: result.data.url,
      expiresInSeconds: result.data.expiresInSeconds,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}
