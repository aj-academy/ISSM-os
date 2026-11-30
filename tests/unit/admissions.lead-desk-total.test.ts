import { describe, expect, it } from "vitest";
import {
  leadDeskHasExtraFilters,
  resolveLeadDeskListTotal,
} from "@/lib/admissions/lead-desk-table";

describe("Lead Desk list total resolution", () => {
  const queueCounts = {
    ALL: 5001,
    MY: 0,
    UNASSIGNED: 5000,
    ASSIGNED: 1,
    NEEDS_FOLLOW_UP: 0,
    OVERDUE: 0,
    QUALIFIED: 0,
    CONVERTED: 1,
  };

  it("uses Unassigned queue RPC total — not the ~200 page window", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 201,
        queue: "UNASSIGNED",
        queueCounts,
        hasExtraFilters: false,
        pageRowCount: 200,
        page: 1,
        pageSize: 200,
      }),
    ).toBe(5000);
  });

  it("uses All queue total when queue is ALL", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 101,
        queue: "ALL",
        queueCounts,
        hasExtraFilters: false,
        pageRowCount: 100,
        page: 1,
        pageSize: 100,
      }),
    ).toBe(5001);
  });

  it("does not keep page heuristic (of 1201) when KPI total is ready", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 1201,
        queue: "ALL",
        queueCounts,
        hasExtraFilters: false,
        pageRowCount: 200,
        page: 6,
        pageSize: 200,
      }),
    ).toBe(5001);
  });

  it("keeps heuristic floor when search/extra filters are active", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 201,
        queue: "UNASSIGNED",
        queueCounts,
        hasExtraFilters: true,
        pageRowCount: 200,
        page: 1,
        pageSize: 200,
      }),
    ).toBe(201);
  });

  it("prefers exact list totals over the pageSize+1 probe", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 2487,
        listTotalExact: true,
        queue: "ALL",
        queueCounts,
        hasExtraFilters: true,
        pageRowCount: 100,
        page: 1,
        pageSize: 100,
      }),
    ).toBe(2487);
  });

  it("trusts exact total even when it equals the old heuristic shape", () => {
    expect(
      resolveLeadDeskListTotal({
        listTotal: 101,
        listTotalExact: true,
        queue: "ALL",
        queueCounts,
        hasExtraFilters: true,
        pageRowCount: 100,
        page: 1,
        pageSize: 100,
      }),
    ).toBe(101);
  });

  it("treats queue alone as not an extra filter", () => {
    expect(leadDeskHasExtraFilters({ search: "", status: "ALL" })).toBe(false);
    expect(leadDeskHasExtraFilters({ search: "ravi" })).toBe(true);
  });
});
