import { describe, expect, it } from "vitest";
import { registrationResponseSchema } from "@/lib/validation/placement";

describe("placement registration validation", () => {
  it("accepts drive id and deliberate responses only", () => {
    const registered = registrationResponseSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      response: "REGISTERED",
    });
    const notInterested = registrationResponseSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      response: "NOT_INTERESTED",
    });
    expect(registered.success).toBe(true);
    expect(notInterested.success).toBe(true);
  });

  it("rejects browser-controlled identity and invalid responses", () => {
    const invalid = registrationResponseSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      response: "EXPIRED",
    });
    const spoofed = registrationResponseSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      response: "REGISTERED",
      studentId: "22222222-2222-4222-8222-222222222222",
      institutionId: "33333333-3333-4333-8333-333333333333",
    });
    expect(invalid.success).toBe(false);
    expect(spoofed.success).toBe(true);
    if (spoofed.success) {
      expect(spoofed.data).not.toHaveProperty("studentId");
      expect(spoofed.data).not.toHaveProperty("institutionId");
    }
  });
});
