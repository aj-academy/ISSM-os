import { describe, expect, it } from "vitest";
import { eligibilityGenerateSchema, eligibilityRuleInputSchema } from "@/lib/validation/placement";
import { parseEligibilityResultQuery } from "@/lib/placement/eligibility-query";

describe("placement eligibility validation", () => {
  it("accepts empty criterion lists as unrestricted", () => {
    const parsed = eligibilityRuleInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.programmeIds).toEqual([]);
      expect(parsed.data.batchIds).toEqual([]);
    }
  });

  it("accepts multiple programme ids", () => {
    const parsed = eligibilityRuleInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      programmeIds: [
        "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333",
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an invalid academic id", () => {
    const parsed = eligibilityRuleInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      programmeIds: ["not-a-uuid"],
    });
    expect(parsed.success).toBe(false);
  });

  it("requires a drive id to generate a snapshot", () => {
    expect(eligibilityGenerateSchema.safeParse({}).success).toBe(false);
    expect(
      eligibilityGenerateSchema.safeParse({
        driveId: "11111111-1111-4111-8111-111111111111",
      }).success,
    ).toBe(true);
  });

  it("parses result filters without treating search as eligibility authority", () => {
    const query = parseEligibilityResultQuery({
      page: "2",
      search: "  21BBA  ",
      filter: "NOT_ELIGIBLE",
    });
    expect(query.page).toBe(2);
    expect(query.search).toBe("21BBA");
    expect(query.filter).toBe("NOT_ELIGIBLE");
    expect(parseEligibilityResultQuery({ filter: "eligible" }).filter).toBe("ALL");
  });
});
