import { describe, expect, it } from "vitest";
import {
  extractWebsiteAwardingUniversityPreference,
  formatApplicationFeeAmount,
  resolveWebsiteAwardingUniversityOption,
  type AwardingUniversityOption,
} from "@/lib/admissions/website-application-contract";

const MBA_2027_UNIVERSITIES: AwardingUniversityOption[] = [
  { id: "11111111-1111-4111-8111-111111111111", code: "ALAGAPPA", name: "Alagappa University" },
  {
    id: "22222222-2222-4222-8222-222222222222",
    code: "MALAYSIA",
    name: "Malaysia University of Science and Technology",
  },
];

describe("Website application awarding university resolution", () => {
  it("resolves Alagappa to the ALAGAPPA university id", () => {
    const pref = extractWebsiteAwardingUniversityPreference({ preferred_university: "Alagappa" });
    expect(pref).toBe("Alagappa");
    const match = resolveWebsiteAwardingUniversityOption(pref, MBA_2027_UNIVERSITIES);
    expect(match).toEqual({
      ok: true,
      awardingUniversityId: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("resolves Malaysia to the MALAYSIA university id", () => {
    const pref = extractWebsiteAwardingUniversityPreference({ location2: "Malaysia" });
    expect(pref).toBe("Malaysia");
    const match = resolveWebsiteAwardingUniversityOption(pref, MBA_2027_UNIVERSITIES);
    expect(match).toEqual({
      ok: true,
      awardingUniversityId: "22222222-2222-4222-8222-222222222222",
    });
  });

  it("accepts blank or literal 'null' university without auto-assigning", () => {
    expect(extractWebsiteAwardingUniversityPreference({})).toBeNull();
    expect(extractWebsiteAwardingUniversityPreference({ preferred_university: "" })).toBeNull();
    expect(extractWebsiteAwardingUniversityPreference({ location2: "null" })).toBeNull();
    expect(resolveWebsiteAwardingUniversityOption(null, MBA_2027_UNIVERSITIES)).toEqual({
      ok: true,
      awardingUniversityId: null,
    });
  });

  it("fails closed on unknown non-blank university preference", () => {
    const pref = extractWebsiteAwardingUniversityPreference({ preferred_university: "Oxford" });
    expect(pref).toBe("Oxford");
    const match = resolveWebsiteAwardingUniversityOption(pref, MBA_2027_UNIVERSITIES);
    expect(match).toEqual({
      ok: false,
      result: "FAILED_MAPPING",
      reason: "UNKNOWN_AWARDING_UNIVERSITY",
    });
  });
});

describe("Application fee amount formatting", () => {
  it("formats 999.00 INR cleanly as ₹999", () => {
    expect(formatApplicationFeeAmount("999.00", "INR")).toBe("₹999");
    expect(formatApplicationFeeAmount("999", "INR")).toBe("₹999");
  });

  it("preserves non-zero paise and returns null for empty input", () => {
    expect(formatApplicationFeeAmount("1199.50", "INR")).toBe("₹1,199.50");
    expect(formatApplicationFeeAmount("", "INR")).toBeNull();
    expect(formatApplicationFeeAmount(null, "INR")).toBeNull();
  });
});
