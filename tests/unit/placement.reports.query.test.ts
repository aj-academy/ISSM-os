import { describe, expect, it } from "vitest";
import {
  computePlacementRate,
  isDateInRange,
  isOfferIssued,
  parsePlacementReportQuery,
  resolveDriveReportDate,
} from "@/lib/placement/reports-query";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

describe("placement reports query + rates", () => {
  it("defaults page size to DEFAULT_PAGE_SIZE and caps at MAX_PAGE_SIZE", () => {
    const defaults = parsePlacementReportQuery({});
    expect(defaults.page).toBe(1);
    expect(defaults.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(defaults.pageSize).toBe(25);

    const capped = parsePlacementReportQuery({ pageSize: 500 });
    expect(capped.pageSize).toBe(MAX_PAGE_SIZE);
    expect(capped.pageSize).toBe(200);
  });

  it("rejects client-supplied institutionId", () => {
    expect(() =>
      parsePlacementReportQuery({ institutionId: "11111111-1111-4111-8111-111111111111" }),
    ).toThrow("PLACEMENT_REPORT_INSTITUTION_CLIENT_FORBIDDEN");
  });

  it("normalizes invalid enums to ALL and validates UUIDs", () => {
    const parsed = parsePlacementReportQuery({
      driveStatus: "NOPE",
      offerStatus: "NOPE",
      joiningStatus: "NOPE",
      companyStatus: "NOPE",
      companyId: "not-a-uuid",
      driveId: "11111111-1111-4111-8111-111111111111",
    });
    expect(parsed.driveStatus).toBe("ALL");
    expect(parsed.offerStatus).toBe("ALL");
    expect(parsed.joiningStatus).toBe("ALL");
    expect(parsed.companyStatus).toBe("ALL");
    expect(parsed.companyId).toBeNull();
    expect(parsed.driveId).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("computes rates and returns null for zero denominator", () => {
    expect(computePlacementRate(5, 10)).toBe(50);
    expect(computePlacementRate(1, 3)).toBe(33.33);
    expect(computePlacementRate(0, 0)).toBeNull();
    expect(computePlacementRate(5, 0)).toBeNull();
    expect(computePlacementRate(Number.NaN, 10)).toBeNull();
    expect(computePlacementRate(1, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("defines Offers Issued via published_at only", () => {
    expect(isOfferIssued({ published_at: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(isOfferIssued({ published_at: null })).toBe(false);
    expect(isOfferIssued({ published_at: undefined })).toBe(false);
  });

  it("uses drive_start_at with created_at fallback for drive date basis", () => {
    expect(
      resolveDriveReportDate({
        drive_start_at: "2026-03-01T00:00:00Z",
        created_at: "2026-01-01T00:00:00Z",
      }),
    ).toEqual({ value: "2026-03-01T00:00:00Z", basis: "drive_start_at" });
    expect(
      resolveDriveReportDate({
        drive_start_at: null,
        created_at: "2026-01-01T00:00:00Z",
      }),
    ).toEqual({ value: "2026-01-01T00:00:00Z", basis: "drive_created_at" });
  });

  it("applies date range inclusively on parsed timestamps", () => {
    expect(isDateInRange("2026-02-15", "2026-02-01", "2026-02-28")).toBe(true);
    expect(isDateInRange("2026-01-15", "2026-02-01", "2026-02-28")).toBe(false);
    expect(isDateInRange(null, "2026-02-01", null)).toBe(false);
    expect(isDateInRange("2026-02-15", null, null)).toBe(true);
  });
});
