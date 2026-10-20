import { describe, expect, it } from "vitest";
import { civilDateTimeToUtcIso } from "@/lib/placement/institution-datetime";
import {
  applyPlacementReportPeriod,
  formatPlacementMonthLabel,
  formatPlacementPeriodLabel,
  formatPlacementWeekLabel,
  monthCivilRange,
  shiftCivilMonth,
  weekCivilRange,
} from "@/lib/placement/reports-period";
import {
  parsePlacementReportsPageQuery,
  placementReportPeriodOnlyInput,
  placementReportsHref,
} from "@/lib/placement/reports-page-query";
import { civilDateRangeToInstants, isDateInRange } from "@/lib/placement/reports-query";
import {
  placementReportDownloadFilename,
  placementReportExportHref,
  placementReportLocalDate,
} from "@/lib/placement/reports-export";
import { mondayOfCivilWeek } from "@/lib/timetable/day-of-week";

const BASE = "/placements/reports";

describe("placement report periods", () => {
  it("defaults to all time and keeps an explicit week across reports", () => {
    expect(parsePlacementReportsPageQuery({}).period).toBe("all");
    const week = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ report: "students", period: "week", week: "2026-10-04" }),
      "2026-10-04",
    );
    expect(week.week).toBe("2026-09-28");
    expect(week.dateFrom).toBe("2026-09-28");
    expect(week.dateTo).toBe("2026-10-04");
    expect(
      placementReportsHref({
        basePath: BASE,
        report: "drives",
        period: "week",
        week: week.week,
        filters: week,
      }),
    ).toBe("/placements/reports?report=drives&period=week&week=2026-09-28&page=1&pageSize=25");
  });

  it("resolves Monday–Sunday weeks, including month and year boundaries", () => {
    expect(mondayOfCivilWeek("2026-09-28")).toBe("2026-09-28");
    expect(mondayOfCivilWeek("2026-10-04")).toBe("2026-09-28");
    expect(weekCivilRange("2026-10-04")).toEqual({
      dateFrom: "2026-09-28",
      dateTo: "2026-10-04",
    });
    expect(formatPlacementWeekLabel("2026-09-28")).toBe("28 Sep – 4 Oct 2026");
    expect(weekCivilRange("2026-12-28")).toEqual({
      dateFrom: "2026-12-28",
      dateTo: "2027-01-03",
    });
    expect(mondayOfCivilWeek("2027-01-03")).toBe("2026-12-28");
    expect(formatPlacementWeekLabel("2026-12-28")).toBe("28 Dec 2026 – 3 Jan 2027");
    expect(weekCivilRange("2026-12-27")).toEqual({
      dateFrom: "2026-12-21",
      dateTo: "2026-12-27",
    });
  });

  it("resolves calendar months, February, and December/January transitions", () => {
    expect(monthCivilRange("2026-10")).toEqual({ dateFrom: "2026-10-01", dateTo: "2026-10-31" });
    expect(monthCivilRange("2026-02")).toEqual({ dateFrom: "2026-02-01", dateTo: "2026-02-28" });
    expect(monthCivilRange("2024-02")).toEqual({ dateFrom: "2024-02-01", dateTo: "2024-02-29" });
    expect(shiftCivilMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftCivilMonth("2027-01", -1)).toBe("2026-12");
    expect(formatPlacementMonthLabel("2026-10")).toBe("October 2026");
    const october = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ period: "month", month: "2026-10" }),
      "2026-10-04",
    );
    expect(october.dateFrom).toBe("2026-10-01");
    expect(october.dateTo).toBe("2026-10-31");
    expect(formatPlacementPeriodLabel(october)).toBe("October 2026");
  });

  it("keeps custom ranges and clears dates for all time", () => {
    const custom = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ dateFrom: "2026-03-01", dateTo: "2026-03-31" }),
      "2026-10-04",
    );
    expect(custom.period).toBe("custom");
    expect(custom.dateFrom).toBe("2026-03-01");
    expect(custom.dateTo).toBe("2026-03-31");
    const all = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ period: "all", dateFrom: "2026-03-01", dateTo: "2026-03-31" }),
      "2026-10-04",
    );
    expect(all.dateFrom).toBeNull();
    expect(all.dateTo).toBeNull();
    expect(formatPlacementPeriodLabel(all)).toBe("All Time");
  });

  it("uses institution-local instants so week edges do not drop a local day", () => {
    const range = weekCivilRange("2026-10-04");
    const bounds = civilDateRangeToInstants(range, (civilDateTime) =>
      civilDateTimeToUtcIso(civilDateTime, "Asia/Kolkata"),
    );
    expect(isDateInRange("2026-09-27T18:30:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(true);
    expect(isDateInRange("2026-09-27T18:29:59.000Z", bounds.dateFrom, bounds.dateTo)).toBe(false);
    expect(isDateInRange("2026-10-04T18:29:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(true);
    expect(isDateInRange("2026-10-04T18:30:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(false);
    expect(placementReportLocalDate("2026-10-04T18:30:00.000Z", "Asia/Kolkata")).toBe("2026-10-05");
    expect(placementReportLocalDate("2026-10-04T18:29:00.000Z", "Asia/Kolkata")).toBe("2026-10-04");
  });

  it("keeps month boundaries in the institution timezone", () => {
    const range = monthCivilRange("2026-10");
    const bounds = civilDateRangeToInstants(range, (civilDateTime) =>
      civilDateTimeToUtcIso(civilDateTime, "Asia/Kolkata"),
    );
    expect(isDateInRange("2026-09-30T18:30:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(true);
    expect(isDateInRange("2026-09-30T18:29:59.000Z", bounds.dateFrom, bounds.dateTo)).toBe(false);
    expect(isDateInRange("2026-10-31T18:29:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(true);
    expect(isDateInRange("2026-10-31T18:30:00.000Z", bounds.dateFrom, bounds.dateTo)).toBe(false);
  });

  it("download href keeps the period and drops pagination", () => {
    const href = placementReportExportHref({
      report: "companies",
      search: "Achievers",
      companyStatus: "ACTIVE",
      period: "month",
      month: "2026-10",
      dateFrom: "2026-10-01",
      dateTo: "2026-10-31",
    });
    expect(href).toContain("search=Achievers");
    expect(href).toContain("companyStatus=ACTIVE");
    expect(href).toContain("period=month");
    expect(href).toContain("month=2026-10");
    expect(href).not.toContain("dateFrom");
    expect(href).not.toContain("page=");
    expect(href).not.toContain("institutionId");
  });

  it("period-only input keeps dates and drops search", () => {
    const query = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({
        report: "companies",
        period: "month",
        month: "2026-10",
        search: "Achievers",
        companyStatus: "ACTIVE",
      }),
      "2026-10-04",
    );
    const current = placementReportPeriodOnlyInput(query, "companies");
    expect(current.dateFrom).toBe("2026-10-01");
    expect(current.dateTo).toBe("2026-10-31");
    expect(current.search).toBeUndefined();
    expect(current.companyStatus).toBeUndefined();
    expect(current.page).toBeUndefined();
  });

  it("builds business filenames without ids", () => {
    const october = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ period: "month", month: "2026-10" }),
      "2026-10-04",
    );
    const week = applyPlacementReportPeriod(
      parsePlacementReportsPageQuery({ period: "week", week: "2026-09-28" }),
      "2026-10-04",
    );
    expect(placementReportDownloadFilename({ kind: "companies", extension: "xlsx", query: october })).toBe(
      "ISSM_Placement_Company_Report_October_2026.xlsx",
    );
    expect(placementReportDownloadFilename({ kind: "drives", extension: "csv", query: october })).toBe(
      "ISSM_Placement_Drive_Report_October_2026.csv",
    );
    expect(placementReportDownloadFilename({ kind: "students", extension: "xlsx", query: october })).toBe(
      "ISSM_Placement_Student_Journey_October_2026.xlsx",
    );
    expect(placementReportDownloadFilename({ kind: "all", extension: "xlsx", query: october })).toBe(
      "ISSM_Placement_Report_October_2026.xlsx",
    );
    expect(placementReportDownloadFilename({ kind: "all", extension: "xlsx", query: week })).toBe(
      "ISSM_Placement_Weekly_Report_2026-09-28_to_2026-10-04.xlsx",
    );
    expect(placementReportDownloadFilename({ kind: "companies", extension: "xlsx", query: week })).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-/i,
    );
  });
});
