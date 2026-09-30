import "server-only";

import {
  ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE,
  type AcademicDocumentsListResult,
  type AcademicDocumentsMutationResult,
  type AcademicDocumentsPersistence,
  type AcademicDocumentsService,
} from "@/lib/academic/documents-service-contract";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { validateAcademicDocumentUploadInput } from "@/lib/validation/academic-documents";
import type {
  AcademicDocumentAccessRole,
  AcademicDocumentListFilters,
  AcademicDocumentMetadata,
  AcademicDocumentUploadInput,
} from "@/types/academic-documents";

function unavailableResult<T>(): AcademicDocumentsMutationResult<T> {
  return {
    ok: false,
    code: "DOCUMENTS_UNAVAILABLE",
    message: ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE,
  };
}

export function getAcademicDocumentsService(): AcademicDocumentsService {
  return {
    persistence(): AcademicDocumentsPersistence {
      if (!isPublicSupabaseConfigured()) return "NOT_CONFIGURED";
      // Academic documents bucket/tables are not deployed yet.
      return "UNAVAILABLE";
    },

    async listDocuments(
      _role: AcademicDocumentAccessRole,
      _filters?: AcademicDocumentListFilters,
    ): Promise<AcademicDocumentsListResult> {
      const persistence = this.persistence();
      return {
        persistence,
        items: [],
        message:
          persistence === "NOT_CONFIGURED"
            ? "Documents is unavailable until Supabase is configured."
            : ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE,
      };
    },

    async getDocument(_role, _documentId): Promise<AcademicDocumentsMutationResult<AcademicDocumentMetadata>> {
      return unavailableResult();
    },

    async prepareUpload(
      _role,
      input: AcademicDocumentUploadInput,
    ): Promise<AcademicDocumentsMutationResult<{ uploadToken: string }>> {
      const issues = validateAcademicDocumentUploadInput(input);
      if (issues.length > 0) {
        return {
          ok: false,
          code: "DOCUMENTS_VALIDATION",
          message: issues[0]?.message ?? "Document upload input is invalid.",
        };
      }
      return unavailableResult();
    },

    async archiveDocument(_role, _documentId) {
      return unavailableResult();
    },

    async getDownloadUrl(_role, _documentId) {
      return unavailableResult();
    },
  };
}
