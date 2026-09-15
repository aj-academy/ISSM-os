import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { PLACEMENT_DRIVE_STATUSES, type PlacementDriveStatus } from "@/types/placement";

export type DriveListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: PlacementDriveStatus | "ALL";
  companyId: string | null;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseDriveListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  status?: unknown;
  companyId?: unknown;
}): DriveListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const statusValue = typeof input.status === "string" ? input.status : "ALL";
  const status =
    statusValue === "ALL" || (PLACEMENT_DRIVE_STATUSES as readonly string[]).includes(statusValue)
      ? (statusValue as DriveListQuery["status"])
      : "ALL";
  const companyId =
    typeof input.companyId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.companyId)
      ? input.companyId
      : null;

  return { page, pageSize, search, status, companyId };
}

export function driveListOffset(query: DriveListQuery) {
  return (query.page - 1) * query.pageSize;
}
