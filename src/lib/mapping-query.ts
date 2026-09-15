import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import type { MappingListQuery } from "@/types/academic-mapping";

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}

export function parseMappingQuery(input: Record<string, string | string[] | undefined>): MappingListQuery {
  const status = input.status === "ENDED" || input.status === "ALL" ? input.status : "ACTIVE";
  return {
    page: toPositiveInt(input.page, DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE)),
    search: typeof input.search === "string" ? input.search.trim() : "",
    status,
    programmeId: typeof input.programmeId === "string" ? input.programmeId : undefined,
    batchId: typeof input.batchId === "string" ? input.batchId : undefined,
    semesterId: typeof input.semesterId === "string" ? input.semesterId : undefined,
    sectionId: typeof input.sectionId === "string" ? input.sectionId : undefined,
    subjectId: typeof input.subjectId === "string" ? input.subjectId : undefined,
    facultyProfileId: typeof input.facultyProfileId === "string" ? input.facultyProfileId : undefined,
  };
}
