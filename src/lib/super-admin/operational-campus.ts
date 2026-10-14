/**
 * GSA operational campus predicates.
 * Campus identity is a UUID. ALU and MUST are not special cases.
 * Staff campus is an active user_campus_access row.
 * Student campus is student_profiles.current_campus_id.
 * A Global Super Admin with no grant is not part of a campus population.
 */

export const OPERATIONAL_USER_PAGE_SIZE = 25;

export type CampusColumnFilter = { column: string; value: string } | null;

const CAMPUS_SCOPED_DATASETS = new Set(["batches", "sections", "assessments", "attendance"]);

export function academicDatasetCampusFilter(
  dataset: string,
  campusId: string | null | undefined,
): CampusColumnFilter {
  const id = campusId?.trim() ?? "";
  if (!id || !CAMPUS_SCOPED_DATASETS.has(dataset)) return null;
  if (dataset === "assessments" || dataset === "attendance") {
    return { column: "sections.campus_id", value: id };
  }
  return { column: "campus_id", value: id };
}

export function operationalPersonIncluded(input: {
  staffCampusIds: readonly string[];
  studentCurrentCampusId?: string | null;
  selectedCampusId: string | null | undefined;
}): boolean {
  const selected = input.selectedCampusId?.trim() ?? "";
  if (!selected) return true;
  if (input.staffCampusIds.some((id) => id === selected)) return true;
  return input.studentCurrentCampusId === selected;
}

export function mergeOperationalUserIds(
  staffUserIds: Iterable<string | null | undefined>,
  studentUserIds: Iterable<string | null | undefined>,
): Set<string> {
  const ids = new Set<string>();
  for (const id of staffUserIds) if (id) ids.add(id);
  for (const id of studentUserIds) if (id) ids.add(id);
  return ids;
}

/** null = no search. "" = search text had no usable characters. */
export function operationalSearchToken(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const token = raw.trim().replace(/[%_,()*\\]/g, "").slice(0, 80);
  return token.length > 0 ? token : "";
}

export function operationalPageBounds(page: number, pageSize: number) {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeSize = Math.min(Math.max(Math.floor(pageSize) || 1, 1), 50);
  return { page: safePage, pageSize: safeSize, from: (safePage - 1) * safeSize };
}

export function pageOperationalRows<T>(rows: readonly T[], page: number, pageSize: number) {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeSize = Math.min(Math.max(Math.floor(pageSize) || 1, 1), 50);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const current = Math.min(safePage, totalPages);
  const start = (current - 1) * safeSize;
  return {
    page: current,
    pageSize: safeSize,
    total,
    totalPages,
    items: rows.slice(start, start + safeSize),
  };
}
