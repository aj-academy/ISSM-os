import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, toPositiveInt } from "@/lib/pagination";
import {
  ACADEMIC_TEACHING_MATERIAL_STATUSES,
  type AcademicTeachingMaterialStatus,
} from "@/types/academic-teaching-materials";

export type TeachingMaterialsListQuery = {
  page: number;
  pageSize: number;
  q: string;
  status: AcademicTeachingMaterialStatus | "ALL";
  subjectId: string | "ALL";
};

function first(value: unknown) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseTeachingMaterialsListQuery(
  input: Record<string, string | string[] | undefined>,
): TeachingMaterialsListQuery {
  const page = toPositiveInt(first(input.page), DEFAULT_PAGE);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE),
  );
  const q = String(first(input.q) ?? first(input.search) ?? "").trim();
  const statusRaw = String(first(input.status) ?? "ALL").trim().toUpperCase();
  const status = ACADEMIC_TEACHING_MATERIAL_STATUSES.includes(
    statusRaw as AcademicTeachingMaterialStatus,
  )
    ? (statusRaw as AcademicTeachingMaterialStatus)
    : "ALL";
  const subjectRaw = String(first(input.subjectId) ?? first(input.subject) ?? "ALL").trim();
  const subjectId = subjectRaw !== "ALL" && UUID_RE.test(subjectRaw) ? subjectRaw : "ALL";

  return { page, pageSize, q, status, subjectId };
}

export function teachingMaterialsListHref(
  basePath: string,
  query: TeachingMaterialsListQuery,
  patch: Partial<TeachingMaterialsListQuery> = {},
): string {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  params.set("page", String(next.page));
  params.set("pageSize", String(next.pageSize));
  if (next.q) params.set("q", next.q);
  if (next.status !== "ALL") params.set("status", next.status);
  if (next.subjectId !== "ALL") params.set("subjectId", next.subjectId);
  return `${basePath}?${params.toString()}`;
}
