import { anyScopeMatches } from "@/lib/academic/scope";
import type { CoordinatorScope } from "@/types/academic-mapping";

export function uniqueCount(values: Array<string | null | undefined>) {
  return new Set(values.filter((value): value is string => Boolean(value))).size;
}

export function countStudentsWithoutActiveEnrolment(
  activeStudentIds: string[],
  activeEnrolmentStudentIds: string[],
) {
  const enrolled = new Set(activeEnrolmentStudentIds);
  return activeStudentIds.filter((id) => !enrolled.has(id)).length;
}

export function classPlacementKey(row: {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
}) {
  return `${row.programmeId}|${row.batchId}|${row.semesterId}|${row.sectionId}`;
}

export function dedupeMappedStudentCount(studentProfileIds: string[]) {
  return uniqueCount(studentProfileIds);
}

export function mappedStudentCountFromAssignments(
  assignments: Array<{
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
    status: string;
  }>,
  enrolments: Array<{
    studentProfileId: string;
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
    status: string;
  }>,
) {
  const keys = new Set(
    assignments.filter((row) => row.status === "ACTIVE").map(classPlacementKey),
  );
  return dedupeMappedStudentCount(
    enrolments
      .filter((row) => row.status === "ACTIVE" && keys.has(classPlacementKey(row)))
      .map((row) => row.studentProfileId),
  );
}

export function isCurrentPlacement(status: string) {
  return status === "ACTIVE";
}

export function currentPlacementOf<T extends { status: string }>(enrolments: T[]): T | null {
  return enrolments.find((row) => isCurrentPlacement(row.status)) ?? null;
}

export function previousEnrolmentCount(enrolments: Array<{ status: string }>) {
  return enrolments.filter((row) => row.status === "CLOSED").length;
}

export function shouldQueryCoordinatorAggregates(scopes: CoordinatorScope[]) {
  return scopes.length > 0;
}

export function coordinatorScopedCount<
  T extends {
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
    status?: string;
  },
>(scopes: CoordinatorScope[], rows: T[], status = "ACTIVE") {
  if (!shouldQueryCoordinatorAggregates(scopes)) {
    return 0;
  }
  return rows.filter(
    (row) => (row.status ?? status) === status && anyScopeMatches(scopes, row),
  ).length;
}

export function isPendingImportAcademicMapping(row: {
  academicMappingStatus: string;
  pendingAcademicMapping?: {
    programmeId?: string;
    batchId?: string;
    semesterId?: string;
    sectionId?: string;
  } | null;
}) {
  if (row.academicMappingStatus !== "NONE" && row.academicMappingStatus !== "PENDING") {
    return false;
  }
  const mapping = row.pendingAcademicMapping;
  return Boolean(mapping?.programmeId && mapping.batchId && mapping.semesterId && mapping.sectionId);
}

export const FACULTY_SELECTOR_FIELDS = [
  "facultyProfileId",
  "employeeId",
  "fullName",
  "department",
  "designation",
  "status",
] as const;

export const FACULTY_SELECTOR_FORBIDDEN_FIELDS = [
  "phone",
  "official_email",
  "officialEmail",
  "email",
  "user_id",
  "userId",
  "institution_id",
  "institutionId",
  "created_by",
  "updated_by",
];

export function facultySelectorHasOnlyApprovedFields(row: Record<string, unknown>) {
  const keys = Object.keys(row);
  if (keys.some((key) => FACULTY_SELECTOR_FORBIDDEN_FIELDS.includes(key))) {
    return false;
  }
  return keys.every((key) =>
    (FACULTY_SELECTOR_FIELDS as readonly string[]).includes(key),
  );
}
