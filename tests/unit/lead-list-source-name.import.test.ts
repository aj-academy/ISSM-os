import { describe, expect, it } from "vitest";
import { leadListSourceName } from "@/lib/admissions/lead-list-presentation";

describe("leadListSourceName for imports", () => {
  it("shows the import-selected catalogue source instead of Excel Import", () => {
    expect(
      leadListSourceName({
        source: "WALK_IN",
        primary_source_name: "Walk-in",
        source_vendor_label: "Excel Import",
        creation_method_code: "EXCEL_IMPORT",
        creation_method_label: "Excel Import",
      }),
    ).toBe("Walk-in");
  });

  it("shows a custom import source name from primary_source_name", () => {
    expect(
      leadListSourceName({
        source: "ANAND_PARTNERS",
        primary_source_name: "Anand Partners",
        source_vendor_label: "Anand Partners",
        creation_method_code: "EXCEL_IMPORT",
        creation_method_label: "Excel Import",
      }),
    ).toBe("Anand Partners");
  });

  it("falls back to catalogue label when vendor was overwritten by import channel", () => {
    expect(
      leadListSourceName({
        source: "META_LEAD_ADS",
        primary_source_name: null,
        source_vendor_label: "Excel Import",
        creation_method_code: "EXCEL_IMPORT",
        creation_method_label: "Excel Import",
      }),
    ).toBe("Meta Lead Ads");
  });

  it("keeps Manual Entry when there is no usable source identity", () => {
    expect(
      leadListSourceName({
        source: "OTHER",
        primary_source_name: null,
        source_vendor_label: null,
        creation_method_code: "MANUAL_ENTRY",
        creation_method_label: "Manual Entry",
      }),
    ).toBe("Manual Entry");
  });
});
