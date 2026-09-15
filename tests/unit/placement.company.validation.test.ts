import { describe, expect, it } from "vitest";
import { companyInputSchema, companyStatusSchema } from "@/lib/validation/placement";

describe("placement company validation", () => {
  it("accepts a valid company and normalizes the code", () => {
    const result = companyInputSchema.safeParse({
      companyCode: " acme-01 ",
      companyName: "  Acme Consulting  ",
      industry: " IT Services ",
      website: "https://acme.example",
      contactPersonName: " Priya Rao ",
      contactPersonEmail: "  Priya.Rao@ACME.example  ",
      contactPersonMobile: " 9876543210 ",
      internalNotes: " Preferred recruiter. ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.companyCode).toBe("ACME-01");
      expect(result.data.companyName).toBe("Acme Consulting");
      expect(result.data.industry).toBe("IT Services");
      expect(result.data.contactPersonEmail).toBe("priya.rao@acme.example");
      expect(result.data.status).toBe("ACTIVE");
    }
  });

  it("treats blank optional fields as null", () => {
    const result = companyInputSchema.safeParse({
      companyCode: "ACME02",
      companyName: "Acme Two",
      industry: "   ",
      website: "",
      contactPersonEmail: " ",
      internalNotes: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.industry).toBeNull();
      expect(result.data.website).toBeNull();
      expect(result.data.contactPersonEmail).toBeNull();
      expect(result.data.internalNotes).toBeNull();
    }
  });

  it("rejects a blank company code", () => {
    expect(
      companyInputSchema.safeParse({
        companyCode: "   ",
        companyName: "Acme",
      }).success,
    ).toBe(false);
  });

  it("rejects a malformed company code", () => {
    expect(
      companyInputSchema.safeParse({
        companyCode: "ACME 01",
        companyName: "Acme",
      }).success,
    ).toBe(false);
    expect(
      companyInputSchema.safeParse({
        companyCode: "-ACME",
        companyName: "Acme",
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid contact email", () => {
    expect(
      companyInputSchema.safeParse({
        companyCode: "ACME03",
        companyName: "Acme Three",
        contactPersonEmail: "not-an-email",
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid website URL", () => {
    expect(
      companyInputSchema.safeParse({
        companyCode: "ACME04",
        companyName: "Acme Four",
        website: "acme.example",
      }).success,
    ).toBe(false);
    expect(
      companyInputSchema.safeParse({
        companyCode: "ACME05",
        companyName: "Acme Five",
        website: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid status", () => {
    expect(
      companyInputSchema.safeParse({
        companyCode: "ACME06",
        companyName: "Acme Six",
        status: "ARCHIVED",
      }).success,
    ).toBe(false);
    expect(
      companyStatusSchema.safeParse({
        id: "11111111-1111-4111-8111-111111111111",
        status: "DELETED",
      }).success,
    ).toBe(false);
  });
});
