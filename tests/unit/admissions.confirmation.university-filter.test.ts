import { describe, expect, it } from "vitest";
import { admissionConfirmationListFilterSchema } from "@/lib/validation/admissions";

const ALAGAPPA = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("admissionConfirmationListFilterSchema university filter", () => {
  it("accepts All Universities, UUID, and University Not Set", () => {
    expect(admissionConfirmationListFilterSchema.parse({}).awardingUniversityId).toBe("");
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: ALAGAPPA })
        .awardingUniversityId,
    ).toBe(ALAGAPPA);
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: "NONE" })
        .awardingUniversityId,
    ).toBe("NONE");
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: OTHER })
        .awardingUniversityId,
    ).toBe(OTHER);
  });

  it("treats invalid and empty university params as All Universities", () => {
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: "not-a-uuid" })
        .awardingUniversityId,
    ).toBe("");
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: "" })
        .awardingUniversityId,
    ).toBe("");
    expect(
      admissionConfirmationListFilterSchema.parse({ awardingUniversityId: "   " })
        .awardingUniversityId,
    ).toBe("");
  });

  it("preserves status, handover, and search with university filter", () => {
    const parsed = admissionConfirmationListFilterSchema.parse({
      status: "CONFIRMED",
      handoverStatus: "COMPLETED",
      search: " ADM-001 ",
      awardingUniversityId: ALAGAPPA,
    });
    expect(parsed.status).toBe("CONFIRMED");
    expect(parsed.handoverStatus).toBe("COMPLETED");
    expect(parsed.search).toBe("ADM-001");
    expect(parsed.awardingUniversityId).toBe(ALAGAPPA);
  });

  it("supports READY pre-confirmation and CANCELLED with university", () => {
    expect(
      admissionConfirmationListFilterSchema.parse({
        status: "READY",
        awardingUniversityId: "NONE",
      }),
    ).toMatchObject({ status: "READY", awardingUniversityId: "NONE" });
    expect(
      admissionConfirmationListFilterSchema.parse({
        status: "CANCELLED",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({ status: "CANCELLED", awardingUniversityId: ALAGAPPA });
  });

  it("rejects unknown keys", () => {
    const result = admissionConfirmationListFilterSchema.safeParse({
      status: "CONFIRMED",
      unexpectedField: "value",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.code === "unrecognized_keys")).toBe(true);
    }
  });

  it("keeps search, status, and handover combinations with university filters", () => {
    expect(
      admissionConfirmationListFilterSchema.parse({
        status: "confirmed",
        handoverStatus: "completed",
        search: "late-page",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({
      status: "CONFIRMED",
      handoverStatus: "COMPLETED",
      search: "late-page",
      awardingUniversityId: ALAGAPPA,
    });
    expect(
      admissionConfirmationListFilterSchema.parse({
        status: "READY",
        handoverStatus: "NONE",
        awardingUniversityId: "NONE",
      }),
    ).toMatchObject({
      status: "READY",
      handoverStatus: "NONE",
      awardingUniversityId: "NONE",
    });
    expect(
      admissionConfirmationListFilterSchema.parse({
        status: "not-a-status",
        handoverStatus: "not-a-handover",
        awardingUniversityId: "bad id",
      }),
    ).toMatchObject({
      awardingUniversityId: "",
    });
  });

  it("supports handover NONE / FAILED with university", () => {
    expect(
      admissionConfirmationListFilterSchema.parse({
        handoverStatus: "NONE",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({ handoverStatus: "NONE", awardingUniversityId: ALAGAPPA });
    expect(
      admissionConfirmationListFilterSchema.parse({
        handoverStatus: "FAILED",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({ handoverStatus: "FAILED", awardingUniversityId: ALAGAPPA });
    expect(
      admissionConfirmationListFilterSchema.parse({
        handoverStatus: "NEEDS_REVIEW",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({ handoverStatus: "NEEDS_REVIEW", awardingUniversityId: ALAGAPPA });
  });
});
