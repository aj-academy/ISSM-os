/**
 * Bounded multi-page retrieval for PostgREST/Supabase list queries.
 * Prevents silent truncation at the API max-rows default (~1000).
 */

export type BoundedPageError = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

export type BoundedPageResult<T> = {
  rows: T[];
  error?: BoundedPageError | null;
};

export class BoundedPageFetchError extends Error {
  readonly code = "BOUNDED_PAGE_FETCH_FAILED";

  constructor(
    message: string,
    readonly causeError?: BoundedPageError | null,
  ) {
    super(message);
    this.name = "BoundedPageFetchError";
  }
}

export type CollectBoundedPagesOptions = {
  pageSize: number;
  /** When set, retrieved unique row count must match exactly. */
  expectedTotal?: number | null;
  /** Safety cap against infinite loops (default 200). */
  maxPages?: number;
  onError?: (error: BoundedPageError) => void;
};

/**
 * Fetch every page until a short page is returned.
 * Any page error fails the entire operation (no partial success).
 * Rows are de-duplicated by `id` while preserving first-seen order.
 */
export async function collectBoundedPages<T extends { id: string }>(
  fetchPage: (from: number, to: number) => Promise<BoundedPageResult<T>>,
  options: CollectBoundedPagesOptions,
): Promise<T[]> {
  const pageSize = options.pageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new BoundedPageFetchError("Invalid page size for bounded retrieval.");
  }

  const maxPages = options.maxPages ?? 200;
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new BoundedPageFetchError("Invalid maxPages for bounded retrieval.");
  }

  const all: T[] = [];
  const seen = new Set<string>();

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const from = pageIndex * pageSize;
    const to = from + pageSize - 1;
    const { rows, error } = await fetchPage(from, to);

    if (error) {
      options.onError?.(error);
      throw new BoundedPageFetchError("Bounded page fetch failed.", error);
    }

    const page = rows ?? [];
    for (const row of page) {
      if (!row?.id || seen.has(row.id)) continue;
      seen.add(row.id);
      all.push(row);
    }

    if (page.length < pageSize) {
      break;
    }

    if (pageIndex === maxPages - 1) {
      throw new BoundedPageFetchError(
        "Exceeded safe maximum number of retrieval pages.",
      );
    }
  }

  if (
    options.expectedTotal != null &&
    Number.isFinite(options.expectedTotal) &&
    all.length !== options.expectedTotal
  ) {
    throw new BoundedPageFetchError(
      `Expected ${options.expectedTotal} rows but retrieved ${all.length}.`,
    );
  }

  return all;
}
