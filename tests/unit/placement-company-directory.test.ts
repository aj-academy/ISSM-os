import { describe, expect, it } from "vitest";
import { parsePlacementCompanyDirectoryQuery } from "@/lib/placement/company-directory";

describe("placement company directory query", () => {
  it("defaults to 25 rows ordered by latest update, then id", () => {
    const query = parsePlacementCompanyDirectoryQuery({});
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(25);
    expect(query.status).toBe("ACTIVE");
    expect(query.sort).toBeNull();
    expect(query.orderColumn).toBe("updated_at");
    expect(query.ascending).toBe(false);
  });

  it("keeps an allowed page size and a whitelist sort", () => {
    const query = parsePlacementCompanyDirectoryQuery({
      page: "2",
      pageSize: "50",
      search: " acme ",
      status: "ARCHIVED",
      sortKey: "company_name",
      sortDirection: "asc",
    });
    expect(query).toMatchObject({
      page: 2,
      pageSize: 50,
      search: "acme",
      status: "ARCHIVED",
      orderColumn: "company_name",
      ascending: true,
    });
  });

  it("rejects an unknown sort and a page size outside the shared control", () => {
    const query = parsePlacementCompanyDirectoryQuery({
      pageSize: "15",
      sortKey: "internal_notes",
      sortDirection: "desc",
    });
    expect(query.pageSize).toBe(25);
    expect(query.sort).toBeNull();
    expect(query.orderColumn).toBe("updated_at");
  });
});
