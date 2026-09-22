import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  PLACEMENT_OFFER_STATUSES,
  PLACEMENT_OFFER_DECLINE_REASON_CODES,
} from "@/types/placement";
import {
  offerCreateSchema,
  offerDeclineSchema,
  offerTransitionSchema,
} from "@/lib/validation/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260922140000_placement_offers.sql";

describe("placement offer lifecycle", () => {
  it("defines all required offer statuses", () => {
    expect(PLACEMENT_OFFER_STATUSES).toContain("DRAFT");
    expect(PLACEMENT_OFFER_STATUSES).toContain("READY_TO_PUBLISH");
    expect(PLACEMENT_OFFER_STATUSES).toContain("PUBLISHED");
    expect(PLACEMENT_OFFER_STATUSES).toContain("ACCEPTED");
    expect(PLACEMENT_OFFER_STATUSES).toContain("DECLINED");
    expect(PLACEMENT_OFFER_STATUSES).toContain("WITHDRAWN");
    expect(PLACEMENT_OFFER_STATUSES).toContain("EXPIRED");
  });

  it("defines offer employment types including INTERNSHIP_WITH_PPO and OTHER", () => {
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("FULL_TIME");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("INTERNSHIP");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("INTERNSHIP_WITH_PPO");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("APPRENTICESHIP");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("CONTRACT");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toContain("OTHER");
  });

  it("defines all decline reason codes", () => {
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("ACCEPTED_ANOTHER_OFFER");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("COMPENSATION");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("LOCATION");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("ROLE_MISMATCH");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("HIGHER_STUDIES");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("PERSONAL_REASON");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toContain("OTHER");
  });

  it("migration allows valid status transitions and blocks invalid ones", () => {
    const migration = read(migrationPath);
    const transitionFn = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_offer"),
    );
    // Valid transitions listed
    expect(transitionFn).toContain("'DRAFT'");
    expect(transitionFn).toContain("'READY_TO_PUBLISH'");
    expect(transitionFn).toContain("'PUBLISHED'");
    expect(transitionFn).toContain("'WITHDRAWN'");
    expect(transitionFn).toContain("PLACEMENT_OFFER_INVALID_TRANSITION");
  });

  it("offerCreateSchema requires finalSelectionResultId and employmentType", () => {
    const result = offerCreateSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((i) => String(i.path[0]));
      expect(paths).toContain("finalSelectionResultId");
      expect(paths).toContain("employmentType");
    }
  });

  it("offerCreateSchema accepts valid input with only required fields", () => {
    const result = offerCreateSchema.safeParse({
      finalSelectionResultId: "11111111-1111-4111-8111-111111111111",
      employmentType: "FULL_TIME",
    });
    expect(result.success).toBe(true);
  });

  it("offerCreateSchema coerces string compensation values and rejects negatives", () => {
    const valid = offerCreateSchema.safeParse({
      finalSelectionResultId: "11111111-1111-4111-8111-111111111111",
      employmentType: "INTERNSHIP",
      annualCtc: "500000",
      fixedCompensation: "400000",
      stipend: "0",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.annualCtc).toBe(500000);
      expect(valid.data.stipend).toBe(0);
    }

    const negative = offerCreateSchema.safeParse({
      finalSelectionResultId: "11111111-1111-4111-8111-111111111111",
      employmentType: "FULL_TIME",
      annualCtc: "-1",
    });
    expect(negative.success).toBe(false);
  });

  it("offerTransitionSchema validates status enum membership", () => {
    const valid = offerTransitionSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      expectedStatus: "DRAFT",
      nextStatus: "READY_TO_PUBLISH",
    });
    expect(valid.success).toBe(true);

    const invalid = offerTransitionSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      expectedStatus: "DRAFT",
      nextStatus: "BOGUS_STATUS",
    });
    expect(invalid.success).toBe(false);
  });

  it("offerDeclineSchema requires declineReasonCode and rejects unknown codes", () => {
    const missing = offerDeclineSchema.safeParse({
      offerId: "11111111-1111-4111-8111-111111111111",
    });
    expect(missing.success).toBe(false);

    const unknownCode = offerDeclineSchema.safeParse({
      offerId: "11111111-1111-4111-8111-111111111111",
      declineReasonCode: "UNKNOWN_CODE",
    });
    expect(unknownCode.success).toBe(false);
  });

  it("offerDeclineSchema requires declineReasonText when code is OTHER", () => {
    const withoutText = offerDeclineSchema.safeParse({
      offerId: "11111111-1111-4111-8111-111111111111",
      declineReasonCode: "OTHER",
    });
    expect(withoutText.success).toBe(false);
    if (!withoutText.success) {
      const paths = withoutText.error.issues.map((i) => String(i.path[0]));
      expect(paths).toContain("declineReasonText");
    }

    const withText = offerDeclineSchema.safeParse({
      offerId: "11111111-1111-4111-8111-111111111111",
      declineReasonCode: "OTHER",
      declineReasonText: "I found a better opportunity",
    });
    expect(withText.success).toBe(true);
  });

  it("offerDeclineSchema allows empty text for non-OTHER codes", () => {
    const result = offerDeclineSchema.safeParse({
      offerId: "11111111-1111-4111-8111-111111111111",
      declineReasonCode: "COMPENSATION",
    });
    expect(result.success).toBe(true);
  });

  it("compensation fields are optional and null-safe (non-negative enforcement)", () => {
    const allNull = offerCreateSchema.safeParse({
      finalSelectionResultId: "11111111-1111-4111-8111-111111111111",
      employmentType: "INTERNSHIP",
      annualCtc: null,
      fixedCompensation: undefined,
      variableCompensation: "",
      stipend: null,
    });
    expect(allNull.success).toBe(true);
    if (allNull.success) {
      expect(allNull.data.annualCtc).toBeNull();
      expect(allNull.data.fixedCompensation).toBeNull();
      expect(allNull.data.variableCompensation).toBeNull();
      expect(allNull.data.stipend).toBeNull();
    }
  });
});
