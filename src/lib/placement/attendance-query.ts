import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { PLACEMENT_ATTENDANCE_STATUSES } from "@/types/placement";

export type AttendanceListFilter = "ALL" | (typeof PLACEMENT_ATTENDANCE_STATUSES)[number] | "UNMARKED";

export type AttendanceListQuery = {
  page: number;
  pageSize: number;
  search: string;
  driveId?: string;
  filter: AttendanceListFilter;
};

export type AttendanceRosterQuery = {
  page: number;
  pageSize: number;
  search: string;
  driveId: string;
  filter: AttendanceListFilter;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

function parseFilter(value: unknown): AttendanceListFilter {
  if (value === "PRESENT" || value === "ABSENT" || value === "UNMARKED" || value === "ALL") {
    return value;
  }
  return "ALL";
}

export function parseAttendanceListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  driveId?: unknown;
  filter?: unknown;
}): AttendanceListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const requestedSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const pageSize = (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(requestedSize)
    ? requestedSize
    : DEFAULT_PAGE_SIZE;
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const driveId =
    typeof input.driveId === "string" && input.driveId.length > 0 ? input.driveId.trim() : undefined;
  return {
    page,
    pageSize,
    search,
    driveId,
    filter: parseFilter(input.filter),
  };
}

export function parseAttendanceRosterQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  driveId?: unknown;
  filter?: unknown;
}): AttendanceRosterQuery {
  const list = parseAttendanceListQuery(input);
  const driveId =
    typeof input.driveId === "string" && input.driveId.trim().length > 0
      ? input.driveId.trim()
      : "";
  return {
    page: list.page,
    pageSize: list.pageSize,
    search: list.search,
    driveId,
    filter: list.filter,
  };
}

export function attendanceListOffset(query: { page: number; pageSize: number }) {
  return (query.page - 1) * query.pageSize;
}
