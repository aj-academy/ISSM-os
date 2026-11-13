"use server";

import { revalidatePath } from "next/cache";
import { isLocalDemoRecordId } from "@/lib/academic/local-demo";
import { getAcademicDocumentsService, uploadAcademicDocument } from "@/server/services/academic-documents/service";
import {
  ADMIN_DOCUMENTS_PATH,
  COORDINATOR_DOCUMENTS_PATH,
  FACULTY_DOCUMENTS_PATH,
  STUDENT_DOCUMENTS_PATH,
} from "@/lib/academic/documents-ui";
import type { AcademicDocumentUploadInput } from "@/types/academic-documents";

function revalidateDocuments() {
  for (const path of [
    ADMIN_DOCUMENTS_PATH,
    COORDINATOR_DOCUMENTS_PATH,
    FACULTY_DOCUMENTS_PATH,
    STUDENT_DOCUMENTS_PATH,
    "/coordinator/documents",
    "/faculty/documents",
    "/student/documents",
  ]) {
    revalidatePath(path);
  }
}

export async function uploadAcademicDocumentAction(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false as const, message: "A file is required." };
  }
  const input: AcademicDocumentUploadInput = {
    ownerType: String(formData.get("ownerType") || "") as AcademicDocumentUploadInput["ownerType"],
    ownerProfileId: String(formData.get("ownerProfileId") || ""),
    category: String(formData.get("category") || "") as AcademicDocumentUploadInput["category"],
    title: String(formData.get("title") || ""),
    description: String(formData.get("description") || "") || null,
    fileName: file.name,
    mimeType: file.type || String(formData.get("mimeType") || ""),
    byteSize: file.size,
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await uploadAcademicDocument(input, bytes);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateDocuments();
  return { ok: true as const, id: result.data.id };
}

export async function archiveAcademicDocumentAction(documentId: string) {
  if (isLocalDemoRecordId(documentId)) {
    return {
      ok: false as const,
      message: "Demo rows are display-only. Archive is blocked in local preview.",
    };
  }
  const service = getAcademicDocumentsService();
  const result = await service.archiveDocument("ACADEMIC_ADMIN", documentId);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateDocuments();
  return { ok: true as const };
}

export async function getAcademicDocumentDownloadUrlAction(documentId: string) {
  if (isLocalDemoRecordId(documentId)) {
    return {
      ok: false as const,
      message: "Demo rows have no storage file. Download is disabled.",
    };
  }
  const service = getAcademicDocumentsService();
  const result = await service.getDownloadUrl("ACADEMIC_ADMIN", documentId);
  if (!result.ok) return { ok: false as const, message: result.message };
  return { ok: true as const, url: result.data.url, expiresInSeconds: result.data.expiresInSeconds };
}
