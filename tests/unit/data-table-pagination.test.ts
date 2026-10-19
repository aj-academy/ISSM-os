import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { paginationNavState } from "@/components/data-table/pagination-nav-state";

describe("DataTablePagination contract", () => {
  it("defaults application page size to 25 with optional 50/100", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(25);
    expect([25, 50, 100]).toContain(DEFAULT_PAGE_SIZE);
  });

  it("disables Previous on first page", () => {
    expect(paginationNavState(1, 5)).toEqual({
      prevDisabled: true,
      nextDisabled: false,
      safeTotalPages: 5,
    });
  });

  it("disables Next on last page", () => {
    expect(paginationNavState(4, 4)).toEqual({
      prevDisabled: false,
      nextDisabled: true,
      safeTotalPages: 4,
    });
  });

  it("treats zero/invalid totalPages as a single page", () => {
    expect(paginationNavState(1, 0)).toEqual({
      prevDisabled: true,
      nextDisabled: true,
      safeTotalPages: 1,
    });
  });
});
