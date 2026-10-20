import "server-only";

import { randomUUID } from "node:crypto";
import {
  type AcademicDocumentsListResult,
  type AcademicDocumentsMutationResult,
  type AcademicDocumentsPersistence,
  type AcademicDocumentsService,
} from "@/lib/academic/documents-service-contract";
import { mapAcademicDocumentsDbError } from "@/lib/academic/documents-db-errors";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { validateAcademicDocumentUploadInput } from "@/lib/validation/academic-documents";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  ACADEMIC_DOCUMENTS_BUCKET,
  ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
  type AcademicDocumentAccessRole,
  type AcademicDocumentAllowedMime,
  type AcademicDocumentCategory,
  type AcademicDocumentListFilters,
  type AcademicDocumentMetadata,
  type AcademicDocumentOwnerType,
  type AcademicDocumentStatus,
  type AcademicDocumentUploadInput,
} from "@/types/academic-documents";

type DocumentRow = {
  id: string;
  institution_id: string;
  owner_type: string;
  student_profile_id: string | null;
  faculty_profile_id: string | null;
  category: string;
  title: string;
  description: string | null;
  storage_path: string;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  status: string;
  uploaded_by: string;
  archived_at: string | null;
  created_at: string;
};

function toMetadata(row: DocumentRow): AcademicDocumentMetadata {
  const ownerProfileId =
    row.owner_type === "STUDENT" ? String(row.student_profile_id) : String(row.faculty_profile_id);
  return {
    id: row.id,
    institutionId: row.institution_id,
    ownerType: row.owner_type as AcademicDocumentOwnerType,
    ownerProfileId,
    category: row.category as AcademicDocumentCategory,
    status: row.status as AcademicDocumentStatus,
    title: row.title,
    description: row.description,
    fileName: row.original_file_name,
    mimeType: row.mime_type as AcademicDocumentAllowedMime,
    byteSize: Number(row.file_size_bytes),
    createdAt: row.created_at,
    createdBy: row.uploaded_by,
    archivedAt: row.archived_at,
  };
}

function safeFileName(name: string) {
  return name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 180);
}

function buildStoragePath(input: {
  institutionId: string;
  ownerType: AcademicDocumentOwnerType;
  ownerProfileId: string;
  documentId: string;
  fileName: string;
}) {
  return [
    input.institutionId,
    input.ownerType,
    input.ownerProfileId,
    input.documentId,
    safeFileName(input.fileName),
  ].join("/");
}

async function resolveInstitutionId(supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>) {
  const { data, error } = await supabase.rpc("current_app_user_institution_id");
  if (error || !data) return null;
  return String(data);
}

export function getAcademicDocumentsService(): AcademicDocumentsService {
  return {
    persistence(): AcademicDocumentsPersistence {
      if (!isPublicSupabaseConfigured()) return "NOT_CONFIGURED";
      return "READY";
    },

    async listDocuments(
      _role: AcademicDocumentAccessRole,
      filters?: AcademicDocumentListFilters,
    ): Promise<AcademicDocumentsListResult> {
      if (!isPublicSupabaseConfigured()) {
        return {
          persistence: "NOT_CONFIGURED",
          items: [],
          total: 0,
          message: "Documents is unavailable until Supabase is configured.",
        };
      }
      const supabase = await createAuthenticatedServerClient();
      const page = Math.max(1, filters?.page ?? 1);
      const pageSize = Math.max(1, Math.min(100, filters?.pageSize ?? DEFAULT_PAGE_SIZE));
      const from = (page - 1) * pageSize;
      let query = supabase
        .from("academic_documents")
        .select(
          "id, institution_id, owner_type, student_profile_id, faculty_profile_id, category, title, description, storage_path, original_file_name, mime_type, file_size_bytes, status, uploaded_by, archived_at, created_at",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);

      if (filters?.ownerType) query = query.eq("owner_type", filters.ownerType);
      if (filters?.ownerProfileId) {
        if (filters.ownerType === "FACULTY") {
          query = query.eq("faculty_profile_id", filters.ownerProfileId);
        } else {
          query = query.eq("student_profile_id", filters.ownerProfileId);
        }
      }
      if (filters?.category) query = query.eq("category", filters.category);
      if (filters?.status) query = query.eq("status", filters.status);
      const searchFilters = postgrestIlikeOr(
        ["title", "original_file_name"],
        filters?.q,
      );
      if (searchFilters) query = query.or(searchFilters);

      const { data, error, count } = await query;
      if (error) {
        throw new AppError("INTERNAL_ERROR", "Documents could not be loaded.");
      }
      return {
        persistence: "READY",
        items: (data ?? []).map((row) => toMetadata(row as DocumentRow)),
        total: count ?? 0,
        message: null,
      };
    },

    async getDocument(
      _role,
      documentId,
    ): Promise<AcademicDocumentsMutationResult<AcademicDocumentMetadata>> {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase
        .from("academic_documents")
        .select(
          "id, institution_id, owner_type, student_profile_id, faculty_profile_id, category, title, description, storage_path, original_file_name, mime_type, file_size_bytes, status, uploaded_by, archived_at, created_at",
        )
        .eq("id", documentId)
        .maybeSingle();
      if (error) return mapAcademicDocumentsDbError(error);
      if (!data) {
        return { ok: false, code: "DOCUMENTS_NOT_FOUND", message: "This document could not be found." };
      }
      return { ok: true, data: toMetadata(data as DocumentRow) };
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
      const supabase = await createAuthenticatedServerClient();
      const institutionId = await resolveInstitutionId(supabase);
      if (!institutionId) {
        return {
          ok: false,
          code: "DOCUMENTS_FORBIDDEN",
          message: "You do not have permission to perform this documents action.",
        };
      }
      const documentId = randomUUID();
      const storagePath = buildStoragePath({
        institutionId,
        ownerType: input.ownerType,
        ownerProfileId: input.ownerProfileId,
        documentId,
        fileName: input.fileName,
      });
      const token = Buffer.from(
        JSON.stringify({
          documentId,
          storagePath,
          ownerType: input.ownerType,
          ownerProfileId: input.ownerProfileId,
          category: input.category,
          title: input.title,
          description: input.description ?? null,
          fileName: input.fileName,
          mimeType: input.mimeType,
          byteSize: input.byteSize,
        }),
        "utf8",
      ).toString("base64url");
      return { ok: true, data: { uploadToken: token } };
    },

    async archiveDocument(_role, documentId) {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("archive_academic_document", {
        p_id: documentId,
      });
      if (error) return mapAcademicDocumentsDbError(error);
      return { ok: true, data: toMetadata(data as DocumentRow) };
    },

    async getDownloadUrl(_role, documentId) {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase
        .from("academic_documents")
        .select("storage_path")
        .eq("id", documentId)
        .maybeSingle();
      if (error) return mapAcademicDocumentsDbError(error);
      if (!data?.storage_path) {
        return { ok: false, code: "DOCUMENTS_NOT_FOUND", message: "This document could not be found." };
      }
      const signed = await supabase.storage
        .from(ACADEMIC_DOCUMENTS_BUCKET)
        .createSignedUrl(String(data.storage_path), ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS);
      if (signed.error || !signed.data?.signedUrl) {
        return {
          ok: false,
          code: "DOCUMENTS_FORBIDDEN",
          message: "Download is not available for this document.",
        };
      }
      return {
        ok: true,
        data: {
          url: signed.data.signedUrl,
          expiresInSeconds: ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
        },
      };
    },
  };
}

/** Full authenticated upload: Storage object then register RPC. No service-role bypass. */
export async function uploadAcademicDocument(
  input: AcademicDocumentUploadInput,
  fileBytes: Uint8Array,
): Promise<AcademicDocumentsMutationResult<AcademicDocumentMetadata>> {
  const issues = validateAcademicDocumentUploadInput(input);
  if (issues.length > 0) {
    return {
      ok: false,
      code: "DOCUMENTS_VALIDATION",
      message: issues[0]?.message ?? "Document upload input is invalid.",
    };
  }
  if (fileBytes.byteLength !== input.byteSize) {
    return {
      ok: false,
      code: "DOCUMENTS_VALIDATION",
      message: "Uploaded file size does not match the declared size.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const institutionId = await resolveInstitutionId(supabase);
  if (!institutionId) {
    return {
      ok: false,
      code: "DOCUMENTS_FORBIDDEN",
      message: "You do not have permission to perform this documents action.",
    };
  }

  const documentId = randomUUID();
  const storagePath = buildStoragePath({
    institutionId,
    ownerType: input.ownerType,
    ownerProfileId: input.ownerProfileId,
    documentId,
    fileName: input.fileName,
  });

  const uploaded = await supabase.storage.from(ACADEMIC_DOCUMENTS_BUCKET).upload(storagePath, fileBytes, {
    contentType: input.mimeType,
    upsert: false,
  });
  if (uploaded.error) {
    return {
      ok: false,
      code: "DOCUMENTS_VALIDATION",
      message: "File could not be stored. Check type, size, and permissions.",
    };
  }

  const { data, error } = await supabase.rpc("register_academic_document", {
    p_id: documentId,
    p_owner_type: input.ownerType,
    p_owner_profile_id: input.ownerProfileId,
    p_category: input.category,
    p_title: input.title,
    p_description: input.description ?? null,
    p_storage_path: storagePath,
    p_original_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_file_size_bytes: input.byteSize,
  });

  if (error) {
    // Best-effort cleanup of the just-uploaded object (may fail without delete policy).
    await supabase.storage.from(ACADEMIC_DOCUMENTS_BUCKET).remove([storagePath]).catch(() => undefined);
    return mapAcademicDocumentsDbError(error);
  }

  return { ok: true, data: toMetadata(data as DocumentRow) };
}
