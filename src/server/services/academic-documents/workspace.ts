import "server-only";

import type { DocumentsListQuery } from "@/lib/academic/documents-list-query";
import { isAppError } from "@/lib/errors/app-error";
import type {
  AcademicDocumentsListResult,
  AcademicDocumentsPersistence,
} from "@/lib/academic/documents-service-contract";
import {
  canArchiveAcademicDocuments,
  canUploadAcademicDocuments,
} from "@/lib/academic/documents-service-contract";
import type { SessionUser } from "@/server/authz/require-user";
import { getAcademicDocumentsService } from "@/server/services/academic-documents/service";
import type {
  AcademicDocumentAccessRole,
  AcademicDocumentMetadata,
  AcademicDocumentListFilters,
} from "@/types/academic-documents";
import { ACADEMIC_DOCUMENT_CATEGORY_LABELS, ACADEMIC_DOCUMENT_CATEGORIES } from "@/types/academic-documents";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type DocumentsSelfOwner = {
  ownerType: "STUDENT" | "FACULTY";
  ownerProfileId: string;
  label: string;
};

export type DocumentsOwnerOption = {
  ownerType: "STUDENT" | "FACULTY";
  ownerProfileId: string;
  label: string;
};

export type DocumentsPageData = {
  role: AcademicDocumentAccessRole;
  persistence: AcademicDocumentsPersistence;
  items: AcademicDocumentMetadata[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  category: DocumentsListQuery["category"];
  status: DocumentsListQuery["status"];
  ownerType: DocumentsListQuery["ownerType"];
  ownerKey: string;
  listBasePath: string;
  message: string | null;
  loadError?: string;
  canUpload: boolean;
  canArchive: boolean;
  uploadEnabled: boolean;
  categories: Array<{ value: string; label: string }>;
  /** When set, upload form binds to the signed-in profile (no raw UUID field). */
  selfOwner: DocumentsSelfOwner | null;
  /** Admin/coordinator selectable owners (labeled — no raw UUID typing). */
  ownerOptions: DocumentsOwnerOption[];
};

function listFiltersFromQuery(query: DocumentsListQuery): AcademicDocumentListFilters {
  const filters: AcademicDocumentListFilters = {
    page: query.page,
    pageSize: query.pageSize,
    q: query.q || undefined,
  };
  if (query.category !== "ALL") filters.category = query.category;
  if (query.status !== "ALL") filters.status = query.status;
  if (query.ownerType !== "ALL") filters.ownerType = query.ownerType;
  if (query.ownerKey) {
    const [type, profileId] = query.ownerKey.split(":");
    if (type === "STUDENT" || type === "FACULTY") {
      filters.ownerType = type;
      filters.ownerProfileId = profileId;
    }
  }
  return filters;
}

async function resolveSelfDocumentOwner(
  session: SessionUser,
  role: AcademicDocumentAccessRole,
): Promise<DocumentsSelfOwner | null> {
  if (role !== "STUDENT" && role !== "FACULTY") return null;
  const supabase = await createAuthenticatedServerClient();
  if (role === "STUDENT") {
    const { data } = await supabase
      .from("student_profiles")
      .select("id, full_name")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (!data?.id) return null;
    return {
      ownerType: "STUDENT",
      ownerProfileId: String(data.id),
      label: String(data.full_name ?? "My student profile"),
    };
  }
  const { data } = await supabase
    .from("faculty_profiles")
    .select("id, full_name")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!data?.id) return null;
  return {
    ownerType: "FACULTY",
    ownerProfileId: String(data.id),
    label: String(data.full_name ?? "My faculty profile"),
  };
}

async function loadOwnerOptions(role: AcademicDocumentAccessRole): Promise<DocumentsOwnerOption[]> {
  if (role !== "ACADEMIC_ADMIN" && role !== "FACULTY_COORDINATOR") return [];
  const supabase = await createAuthenticatedServerClient();
  const [{ data: students }, { data: faculty }] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("id, full_name, register_number")
      .eq("status", "ACTIVE")
      .order("full_name")
      .limit(200),
    supabase
      .from("faculty_profiles")
      .select("id, full_name, employee_id")
      .eq("status", "ACTIVE")
      .order("full_name")
      .limit(200),
  ]);
  return [
    ...(students ?? []).map((row) => ({
      ownerType: "STUDENT" as const,
      ownerProfileId: String(row.id),
      label: `Student · ${row.full_name} (${row.register_number})`,
    })),
    ...(faculty ?? []).map((row) => ({
      ownerType: "FACULTY" as const,
      ownerProfileId: String(row.id),
      label: `Faculty · ${row.full_name} (${row.employee_id})`,
    })),
  ];
}

export async function loadDocumentsListPage(
  session: SessionUser,
  role: AcademicDocumentAccessRole,
  query: DocumentsListQuery,
  listBasePath: string,
): Promise<DocumentsPageData> {
  const service = getAcademicDocumentsService();
  const canUpload = canUploadAcademicDocuments(role);
  const canArchive = canArchiveAcademicDocuments(role);
  const selfOwner = await resolveSelfDocumentOwner(session, role);
  const ownerOptions = await loadOwnerOptions(role);
  let listed: AcademicDocumentsListResult = {
    persistence: "NOT_CONFIGURED",
    items: [],
    total: 0,
    message: "Documents is unavailable until Supabase is configured.",
  };
  let loadError: string | undefined;

  try {
    listed = await service.listDocuments(role, listFiltersFromQuery(query));
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Documents could not be loaded.";
    listed = {
      persistence: service.persistence(),
      items: [],
      total: 0,
      message: null,
    };
  }

  return {
    role,
    persistence: listed.persistence,
    items: listed.items,
    total: listed.total,
    page: query.page,
    pageSize: query.pageSize,
    q: query.q,
    category: query.category,
    status: query.status,
    ownerType: query.ownerType,
    ownerKey: query.ownerKey,
    listBasePath,
    message: loadError ? null : listed.message,
    loadError,
    canUpload,
    canArchive,
    uploadEnabled: listed.persistence === "READY" && canUpload && !loadError,
    categories: ACADEMIC_DOCUMENT_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_DOCUMENT_CATEGORY_LABELS[value],
    })),
    selfOwner,
    ownerOptions,
  };
}
