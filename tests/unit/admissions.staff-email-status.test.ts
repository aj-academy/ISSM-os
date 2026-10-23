import { describe, expect, it } from "vitest";
import { assessmentNoticeKind, staffEmailDeliveryLabel } from "@/lib/admissions/staff-email-status";

describe("staff email delivery labels", () => {
  it("keeps a queued job out of the sent state", () => {
    expect(staffEmailDeliveryLabel({ status: "PENDING" })).toBe("Queued");
    expect(staffEmailDeliveryLabel({ status: "PROCESSING" })).toBe("Processing");
    expect(staffEmailDeliveryLabel({ status: "FAILED" })).toBe("Failed");
  });

  it("does not call a job sent until the provider id is recorded", () => {
    expect(staffEmailDeliveryLabel({ status: "SENT", providerMessageId: null })).toBe("Processing");
    expect(staffEmailDeliveryLabel({ status: "SENT", providerMessageId: "msg_1" })).toBe("Sent");
    expect(staffEmailDeliveryLabel({ status: "DELIVERED", providerMessageId: null })).toBe("Sent");
  });

  it("recognises assessment notices without exposing the link", () => {
    expect(
      assessmentNoticeKind({
        channel: "EMAIL",
        idempotency_key: "assessment-submitted:attempt-1",
        variable_overrides: { assessment_name: "MET" },
      }),
    ).toBe("Submission acknowledgment");
    expect(
      assessmentNoticeKind({
        channel: "EMAIL",
        idempotency_key: "manual:template:applicant:1",
        variable_overrides: { assessment_url: "https://example.test/met/secret" },
      }),
    ).toBe("Assignment invitation");
    expect(
      assessmentNoticeKind({
        channel: "WHATSAPP",
        idempotency_key: "assessment-submitted:attempt-1",
        variable_overrides: {},
      }),
    ).toBeNull();
  });
});
