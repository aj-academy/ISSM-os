import "server-only";

import type { SessionUser } from "@/server/authz/require-user";
import type { AcademicDocumentAccessRole, AcademicDocumentMetadata } from "@/types/academic-documents";
import { getAcademicDocumentsService } from "@/server/services/academic-documents/service";
import type { AcademicDocumentsPersistence } from "@/lib/academic/documents-service-contract";
import {
  canArchiveAcademicDocuments,
  canUploadAcademicDocuments,
} from "@/lib/academic/documents-service-contract";
import { ACADEMIC_DOCUMENT_CATEGORY_LABELS, ACADEMIC_DOCUMENT_CATEGORIES } from "@/types/academic-documents";

export type DocumentsPageData = {
  role: AcademicDocumentAccessRole;
  persistence: AcademicDocumentsPersistence;
  items: AcademicDocumentMetadata[];
  message: string | null;
  canUpload: boolean;
  canArchive: boolean;
  uploadEnabled: boolean;
  categories: Array<{ value: string; label: string }>;
};

export async function loadDocumentsListPage(
  _session: SessionUser,
  role: AcademicDocumentAccessRole,
): Promise<DocumentsPageData> {
  const service = getAcademicDocumentsService();
  const listed = await service.listDocuments(role);
  const canUpload = canUploadAcademicDocuments(role);
  const canArchive = canArchiveAcademicDocuments(role);
  return {
    role,
    persistence: listed.persistence,
    items: listed.items,
    message: listed.message,
    canUpload,
    canArchive,
    uploadEnabled: listed.persistence === "READY" && canUpload,
    categories: ACADEMIC_DOCUMENT_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_DOCUMENT_CATEGORY_LABELS[value],
    })),
  };
}
