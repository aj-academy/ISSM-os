export const DEFAULT_PAGE = 1;
/** Application-wide default for growing operational datasets. */
export const DEFAULT_PAGE_SIZE = 25;
/** Upper bound for list windows (Lead Desk and reports allow up to 200). */
export const MAX_PAGE_SIZE = 200;

export type ListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: "ACTIVE" | "ARCHIVED" | "ALL" | "INACTIVE" | "COMPLETED" | "DISCONTINUED";
};

export function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  status?: unknown;
}): ListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE),
  );
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const allowed = [
    "ACTIVE",
    "ARCHIVED",
    "ALL",
    "INACTIVE",
    "COMPLETED",
    "DISCONTINUED",
  ] as const;
  const status = allowed.includes(input.status as (typeof allowed)[number])
    ? (input.status as ListQuery["status"])
    : "ACTIVE";

  return { page, pageSize, search, status };
}

export function listOffset(query: ListQuery) {
  return (query.page - 1) * query.pageSize;
}
