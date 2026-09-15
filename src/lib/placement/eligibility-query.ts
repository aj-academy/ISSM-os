import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

export type EligibilityResultFilter = "ALL" | "ELIGIBLE" | "NOT_ELIGIBLE";

export type EligibilityResultQuery = {
  page: number;
  pageSize: number;
  search: string;
  filter: EligibilityResultFilter;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseEligibilityResultQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  filter?: unknown;
}): EligibilityResultQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const filterValue = typeof input.filter === "string" ? input.filter : "ALL";
  const filter: EligibilityResultFilter =
    filterValue === "ELIGIBLE" || filterValue === "NOT_ELIGIBLE" || filterValue === "ALL"
      ? filterValue
      : "ALL";
  return { page, pageSize, search, filter };
}

export function eligibilityResultOffset(query: EligibilityResultQuery) {
  return (query.page - 1) * query.pageSize;
}
