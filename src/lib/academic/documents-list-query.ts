import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, toPositiveInt } from "@/lib/pagination";
import {
  ACADEMIC_DOCUMENT_CATEGORIES,
  ACADEMIC_DOCUMENT_STATUSES,
  ACADEMIC_DOCUMENT_OWNER_TYPES,
  type AcademicDocumentCategory,
  type AcademicDocumentOwnerType,
  type AcademicDocumentStatus,
} from "@/types/academic-documents";

export type DocumentsListQuery = {
  page: number;
  pageSize: number;
  q: string;
  category: AcademicDocumentCategory | "ALL";
  status: AcademicDocumentStatus | "ALL";
  ownerType: AcademicDocumentOwnerType | "ALL";
  /** `STUDENT:<profileId>` or `FACULTY:<profileId>` from URL `owner`. */
  ownerKey: string;
};

function first(value: unknown) {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseOwnerKey(raw: unknown): string {
  const value = String(first(raw) ?? "").trim();
  if (!value) return "";
  const [type, id] = value.split(":");
  if (
    (type === "STUDENT" || type === "FACULTY") &&
    id &&
    /^[0-9a-f-]{36}$/i.test(id)
  ) {
    return `${type}:${id}`;
  }
  return "";
}

export function parseDocumentsListQuery(
  input: Record<string, string | string[] | undefined>,
): DocumentsListQuery {
  const page = toPositiveInt(first(input.page), DEFAULT_PAGE);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE),
  );
  const q = String(first(input.q) ?? first(input.search) ?? "").trim();
  const categoryRaw = String(first(input.category) ?? "ALL");
  const category = ACADEMIC_DOCUMENT_CATEGORIES.includes(categoryRaw as AcademicDocumentCategory)
    ? (categoryRaw as AcademicDocumentCategory)
    : "ALL";
  const statusRaw = String(first(input.status) ?? "ALL");
  const status = ACADEMIC_DOCUMENT_STATUSES.includes(statusRaw as AcademicDocumentStatus)
    ? (statusRaw as AcademicDocumentStatus)
    : "ALL";
  const ownerTypeRaw = String(first(input.ownerType) ?? "ALL");
  const ownerType = ACADEMIC_DOCUMENT_OWNER_TYPES.includes(ownerTypeRaw as AcademicDocumentOwnerType)
    ? (ownerTypeRaw as AcademicDocumentOwnerType)
    : "ALL";
  const ownerKey = parseOwnerKey(input.owner);

  return { page, pageSize, q, category, status, ownerType, ownerKey };
}

export function documentsListHref(
  basePath: string,
  query: DocumentsListQuery,
  patch: Partial<DocumentsListQuery> = {},
): string {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  params.set("page", String(next.page));
  params.set("pageSize", String(next.pageSize));
  if (next.q) params.set("q", next.q);
  if (next.category !== "ALL") params.set("category", next.category);
  if (next.status !== "ALL") params.set("status", next.status);
  if (next.ownerType !== "ALL") params.set("ownerType", next.ownerType);
  if (next.ownerKey) params.set("owner", next.ownerKey);
  return `${basePath}?${params.toString()}`;
}
