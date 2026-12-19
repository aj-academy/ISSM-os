/**
 * Academics desk DataTable page sizes.
 * Include 25 so parseListQuery’s default (25) is a valid select value —
 * missing 25 made the page-size control appear broken on Students/Faculty/Setup.
 */
export const ACADEMICS_DESK_PAGE_SIZES = [10, 20, 25, 50, 100, 200] as const;
export type AcademicsDeskPageSize = (typeof ACADEMICS_DESK_PAGE_SIZES)[number];

/** Prefer 50 when callers do not pass an existing size (Lead Desk screenshot default). */
export const ACADEMICS_DESK_DEFAULT_PAGE_SIZE: AcademicsDeskPageSize = 50;

export function normalizeAcademicsDeskPageSize(value: unknown): AcademicsDeskPageSize {
  const n = typeof value === "number" ? value : Number(value);
  if ((ACADEMICS_DESK_PAGE_SIZES as readonly number[]).includes(n)) {
    return n as AcademicsDeskPageSize;
  }
  return ACADEMICS_DESK_DEFAULT_PAGE_SIZE;
}
