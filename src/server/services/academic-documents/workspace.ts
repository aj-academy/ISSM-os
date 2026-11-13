import "server-only";

import {
  documentMatchesLibraryGroup,
  type DocumentLibraryGroup,
} from "@/lib/academic/documents-category-groups";
import { DOCUMENTS_DEMO_FIXTURES } from "@/lib/academic/documents-demo-fixtures";
import type { DocumentsListQuery } from "@/lib/academic/documents-list-query";
import { isLocalDemoPreviewEnabled, isLocalDemoRecordId } from "@/lib/academic/local-demo";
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
  group: DocumentLibraryGroup;
  sort: DocumentsListQuery["sort"];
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
  /** Localhost-only synthetic rows — never written to QA storage. */
  demoPreview: boolean;
};

/** Shell used when the personal file library is not the active Documents tab. */
export function emptyDocumentsPageData(
  role: AcademicDocumentAccessRole,
  listBasePath: string,
  query: DocumentsListQuery,
): DocumentsPageData {
  return {
    role,
    persistence: "NOT_CONFIGURED",
    items: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    q: query.q,
    category: query.category,
    group: query.group,
    sort: query.sort,
    status: query.status,
    ownerType: query.ownerType,
    ownerKey: query.ownerKey,
    listBasePath,
    message: null,
    canUpload: false,
    canArchive: false,
    uploadEnabled: false,
    categories: ACADEMIC_DOCUMENT_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_DOCUMENT_CATEGORY_LABELS[value],
    })),
    selfOwner: null,
    ownerOptions: [],
    demoPreview: false,
  };
}

function listFiltersFromQuery(query: DocumentsListQuery): AcademicDocumentListFilters {
  const filters: AcademicDocumentListFilters = {
    page: query.page,
    pageSize: query.pageSize,
    q: query.q || undefined,
  };
  // Library groups span multiple categories — filter after list when group is set.
  if (query.category !== "ALL" && query.group === "ALL") filters.category = query.category;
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

function filterAndSortDocuments(
  items: AcademicDocumentMetadata[],
  query: DocumentsListQuery,
): AcademicDocumentMetadata[] {
  let next = items.filter((item) => {
    if (query.category !== "ALL" && item.category !== query.category) return false;
    if (!documentMatchesLibraryGroup(item.category, query.group)) return false;
    if (query.status !== "ALL" && item.status !== query.status) return false;
    if (query.ownerType !== "ALL" && item.ownerType !== query.ownerType) return false;
    if (query.q) {
      const hay = `${item.title} ${item.fileName}`.toLowerCase();
      if (!hay.includes(query.q.toLowerCase())) return false;
    }
    return true;
  });
  next = [...next].sort((a, b) => {
    const left = new Date(a.createdAt).getTime();
    const right = new Date(b.createdAt).getTime();
    return query.sort === "uploaded_asc" ? left - right : right - left;
  });
  return next;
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

  let items = listed.items;
  let total = listed.total;
  let demoPreview = false;
  let persistence = listed.persistence;

  if (!loadError && items.length === 0 && isLocalDemoPreviewEnabled()) {
    const demoAll = filterAndSortDocuments(DOCUMENTS_DEMO_FIXTURES, {
      ...query,
      page: 1,
      pageSize: DOCUMENTS_DEMO_FIXTURES.length,
    });
    const start = Math.max(0, (query.page - 1) * query.pageSize);
    items = demoAll.slice(start, start + query.pageSize);
    total = demoAll.length;
    demoPreview = true;
    persistence = "READY";
  } else if (!loadError && (query.group !== "ALL" || query.sort !== "uploaded_desc")) {
    const filtered = filterAndSortDocuments(items, query);
    total = filtered.length;
    const start = Math.max(0, (query.page - 1) * query.pageSize);
    items = filtered.slice(start, start + query.pageSize);
  }

  return {
    role,
    persistence,
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    q: query.q,
    category: query.category,
    group: query.group,
    sort: query.sort,
    status: query.status,
    ownerType: query.ownerType,
    ownerKey: query.ownerKey,
    listBasePath,
    message: loadError ? null : listed.message,
    loadError,
    canUpload,
    canArchive,
    uploadEnabled: persistence === "READY" && canUpload && !loadError && !demoPreview,
    categories: ACADEMIC_DOCUMENT_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_DOCUMENT_CATEGORY_LABELS[value],
    })),
    selfOwner,
    ownerOptions,
    demoPreview,
  };
}

export function isDemoDocumentId(documentId: string) {
  return isLocalDemoRecordId(documentId);
}
