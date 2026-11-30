import { describe, expect, it } from "vitest";
import { listOffset, parseListQuery } from "@/lib/pagination";

describe("MASTER-12 pagination", () => {
  it("defaults to page 1 and pageSize 25", () => {
    expect(parseListQuery({})).toEqual({
      page: 1,
      pageSize: 25,
      search: "",
      status: "ACTIVE",
    });
  });

  it("caps pageSize at 200 and never returns a whole-table fetch size", () => {
    const query = parseListQuery({ page: "2", pageSize: "999", search: " TEST ", status: "ALL" });
    expect(query.pageSize).toBe(200);
    expect(query.page).toBe(2);
    expect(query.search).toBe("TEST");
    expect(listOffset(query)).toBe(200);
  });
});
