import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import {
  TEACHING_ASSIGNMENT_TYPES,
  type TeachingAssignmentTypeFilter,
  type TeachingAssignmentsListQuery,
} from "@/lib/teaching-assignments";
import type { MappingListQuery } from "@/types/academic-mapping";

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value : Array.isArray(value) ? value[0] : undefined;
}

function optionalId(value: string | string[] | undefined) {
  const text = first(value)?.trim();
  return text ? text : undefined;
}

export function parseMappingQuery(
  input: Record<string, string | string[] | undefined>,
): TeachingAssignmentsListQuery {
  const statusRaw = first(input.status);
  const status = statusRaw === "ENDED" || statusRaw === "ALL" ? statusRaw : "ACTIVE";
  const typeRaw = first(input.assignmentType);
  const assignmentType: TeachingAssignmentTypeFilter = TEACHING_ASSIGNMENT_TYPES.includes(
    typeRaw as TeachingAssignmentTypeFilter,
  )
    ? (typeRaw as TeachingAssignmentTypeFilter)
    : "ALL";

  return {
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    search: first(input.search)?.trim() ?? "",
    status,
    assignmentType,
    academicYearId: optionalId(input.academicYearId),
    programmeId: optionalId(input.programmeId),
    batchId: optionalId(input.batchId),
    semesterId: optionalId(input.semesterId),
    sectionId: optionalId(input.sectionId),
    subjectId: optionalId(input.subjectId),
    facultyProfileId: optionalId(input.facultyProfileId),
  };
}

/** @deprecated Prefer TeachingAssignmentsListQuery; kept for call sites typed as MappingListQuery. */
export type { MappingListQuery };
