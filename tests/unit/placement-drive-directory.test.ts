import { describe, expect, it } from "vitest";
import { parseDriveListQuery } from "@/lib/placement/drive-query";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";

describe("placement drive directory query", () => {
  it("defaults to 25 rows ordered by latest update, then id", () => {
    const query = parseDriveListQuery({});
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(25);
    expect(query.status).toBe("ALL");
    expect(query.companyId).toBeNull();
    expect(query.sort).toBeNull();
    expect(query.orderColumn).toBe("updated_at");
    expect(query.ascending).toBe(false);
  });

  it("keeps an allowed page size, company, and whitelist sort", () => {
    const query = parseDriveListQuery({
      page: "3",
      pageSize: "20",
      search: " analyst ",
      status: "OPEN",
      companyId: COMPANY_ID,
      sortKey: "registration_deadline",
      sortDirection: "asc",
    });
    expect(query).toMatchObject({
      page: 3,
      pageSize: 20,
      search: "analyst",
      status: "OPEN",
      companyId: COMPANY_ID,
      orderColumn: "registration_deadline",
      ascending: true,
    });
  });

  it("rejects an unknown sort, a non-uuid company, and a page size outside the shared control", () => {
    const query = parseDriveListQuery({
      pageSize: "15",
      companyId: "not-a-uuid",
      sortKey: "internal_notes",
      sortDirection: "desc",
    });
    expect(query.pageSize).toBe(25);
    expect(query.companyId).toBeNull();
    expect(query.sort).toBeNull();
    expect(query.orderColumn).toBe("updated_at");
  });
});
