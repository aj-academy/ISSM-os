import { describe, expect, it } from "vitest";
import { companyInputSchema, companyStatusSchema } from "@/lib/validation/placement";

describe("placement company validation", () => {
  it("accepts a company without a user-entered code", () => {
    const result = companyInputSchema.safeParse({
      companyName: "  Acme Consulting  ",
      industry: " IT Services ",
      website: "https://acme.example",
      contactPersonName: " Priya Rao ",
      contactPersonRole: " HR Manager ",
      contactPersonEmail: "  Priya.Rao@ACME.example  ",
      contactPersonMobile: " 9876543210 ",
      internalNotes: " Preferred recruiter. ",
      companyCode: "SHOULD-BE-IGNORED",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty("companyCode");
      expect(result.data.companyName).toBe("Acme Consulting");
      expect(result.data.industry).toBe("IT Services");
      expect(result.data.contactPersonRole).toBe("HR Manager");
      expect(result.data.contactPersonEmail).toBe("priya.rao@acme.example");
      expect(result.data.status).toBe("ACTIVE");
    }
  });

  it("treats blank optional fields as null", () => {
    const result = companyInputSchema.safeParse({
      companyName: "Acme Two",
      industry: "   ",
      website: "",
      companyAddress: "  ",
      contactPersonEmail: " ",
      internalNotes: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.industry).toBeNull();
      expect(result.data.website).toBeNull();
      expect(result.data.companyAddress).toBeNull();
      expect(result.data.contactPersonEmail).toBeNull();
      expect(result.data.internalNotes).toBeNull();
    }
  });

  it("accepts an optional company address and rejects overlong values", () => {
    const ok = companyInputSchema.safeParse({
      companyName: "Acme Address",
      companyAddress: "  12 MG Road, Bengaluru  ",
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.companyAddress).toBe("12 MG Road, Bengaluru");

    expect(
      companyInputSchema.safeParse({
        companyName: "Acme Address Long",
        companyAddress: "x".repeat(501),
      }).success,
    ).toBe(false);
  });

  it("rejects a blank company name", () => {
    expect(
      companyInputSchema.safeParse({
        companyName: "   ",
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid contact email", () => {
    expect(
      companyInputSchema.safeParse({
        companyName: "Acme Three",
        contactPersonEmail: "not-an-email",
      }).success,
    ).toBe(false);
  });

  it("accepts a hostname website without rewriting it, and rejects unsafe schemes", () => {
    const host = companyInputSchema.safeParse({
      companyName: "Acme Four",
      website: "acme.example",
    });
    expect(host.success).toBe(true);
    if (host.success) expect(host.data.website).toBe("acme.example");
    expect(
      companyInputSchema.safeParse({
        companyName: "Acme Five",
        website: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      companyInputSchema.safeParse({
        companyName: "Acme Data",
        website: "data:text/html,hi",
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid status", () => {
    expect(
      companyInputSchema.safeParse({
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
