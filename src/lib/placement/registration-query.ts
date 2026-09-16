import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { PLACEMENT_REGISTRATION_STATUSES } from "@/types/placement";

export type RegistrationListFilter = "ALL" | (typeof PLACEMENT_REGISTRATION_STATUSES)[number];

export type RegistrationListQuery = {
  page: number;
  pageSize: number;
  search: string;
  driveId?: string;
  filter: RegistrationListFilter;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseRegistrationListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  driveId?: unknown;
  filter?: unknown;
}): RegistrationListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const driveId =
    typeof input.driveId === "string" && input.driveId.length > 0 ? input.driveId.trim() : undefined;
  const filterValue = typeof input.filter === "string" ? input.filter : "ALL";
  const filter: RegistrationListFilter =
    filterValue === "REGISTERED" || filterValue === "NOT_INTERESTED" || filterValue === "ALL"
      ? filterValue
      : "ALL";
  return { page, pageSize, search, driveId, filter };
}

export function registrationListOffset(query: RegistrationListQuery) {
  return (query.page - 1) * query.pageSize;
}
