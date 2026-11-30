import { describe, expect, it } from "vitest";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayTime,
  toDateInputValue,
} from "@/lib/datetime/display-format";

describe("DD/MM/YY display dates", () => {
  it("pads single-digit days and months and uses a two-digit year", () => {
    expect(formatDisplayDate("2027-01-01")).toBe("01/01/27");
    expect(formatDisplayDate("2026-09-05")).toBe("05/09/26");
    expect(formatDisplayDate("2026-12-31")).toBe("31/12/26");
  });

  it("accepts leap day and rejects a non-leap 29 February", () => {
    expect(formatDisplayDate("2024-02-29")).toBe("29/02/24");
    expect(formatDisplayDate("2025-02-29")).toBe("—");
    expect(formatDisplayDate("2025-02-29T00:00:00.000Z")).toBe("—");
    expect(formatDisplayDate("2024-02-29T23:30")).toBe("29/02/24");
  });

  it("renders null, blank, and invalid values as the fallback", () => {
    expect(formatDisplayDate(null)).toBe("—");
    expect(formatDisplayDate(undefined)).toBe("—");
    expect(formatDisplayDate("")).toBe("—");
    expect(formatDisplayDate("not-a-date")).toBe("—");
    expect(formatDisplayDateTime("nope", { fallback: "" })).toBe("");
  });

  it("does not shift a date-only value into another timezone", () => {
    expect(formatDisplayDate("2026-03-01", { timeZone: "America/Los_Angeles" })).toBe("01/03/26");
    expect(formatDisplayDate("2026-03-01", { timeZone: "Pacific/Auckland" })).toBe("01/03/26");
    expect(formatDisplayDateTime("2026-11-30")).toBe("30/11/26");
  });

  it("keeps a naive civil time as written and converts absolute instants", () => {
    expect(formatDisplayDateTime("2026-11-30T09:05", { timeZone: "America/New_York" })).toBe(
      "30/11/26, 09:05",
    );
    expect(formatDisplayTime("2026-11-30")).toBe("—");
    expect(formatDisplayDateTime("2026-11-30T20:30:00.000Z", { timeZone: "Asia/Kolkata" })).toBe(
      "01/12/26, 02:00",
    );
    expect(formatDisplayDate("2026-03-01T02:30:00.000Z", { timeZone: "America/Los_Angeles" })).toBe(
      "28/02/26",
    );
  });

  it("keeps native date-input values in YYYY-MM-DD", () => {
    expect(toDateInputValue("2026-11-30")).toBe("2026-11-30");
    expect(toDateInputValue("2026-11-30T20:30:00.000Z")).toBe("2026-11-30");
    expect(toDateInputValue("30/11/26")).toBe("");
    expect(toDateInputValue("2025-02-29")).toBe("");
  });

  it("is not a chronological sort key", () => {
    const iso = ["2026-12-31", "2027-01-01", "2024-02-29"];
    expect([...iso].sort()).toEqual(["2024-02-29", "2026-12-31", "2027-01-01"]);
    const display = iso.map((value) => formatDisplayDate(value));
    expect(display).toEqual(["31/12/26", "01/01/27", "29/02/24"]);
    expect([...display].sort()).not.toEqual(display);
  });
});
