import { describe, expect, it } from "vitest";
import {
  isPlaceholderInstitutionName,
  resolveInstitutionEmailName,
} from "@/lib/notifications/resolve-institution-email-name";
import { ISSM_INSTITUTION_DISPLAY_NAME } from "@/lib/email/institution-branding";
import {
  deliveryWebhookSupportedForProvider,
  providerAcceptedIsNotDelivered,
} from "@/lib/notifications/delivery-states";
import {
  isEmailInboundEnabled,
  parseResendInboundIdentity,
  inboundCrmRemark,
} from "@/lib/email/inbound-feature";

describe("resolveInstitutionEmailName", () => {
  it("prefers metadata institution name over lookup and fallback", () => {
    expect(
      resolveInstitutionEmailName({
        metadataInstitutionName: "ISSM Business School",
        lookedUpInstitutionName: "Other College",
      }),
    ).toBe("ISSM Business School");
  });

  it("rejects the legacy Your college placeholder", () => {
    expect(isPlaceholderInstitutionName("Your college")).toBe(true);
    expect(
      resolveInstitutionEmailName({
        metadataInstitutionName: "Your college",
        lookedUpInstitutionName: "QA College",
      }),
    ).toBe("QA College");
  });

  it("falls back to ISSM brand display name", () => {
    expect(resolveInstitutionEmailName({})).toBe(ISSM_INSTITUTION_DISPLAY_NAME);
  });
});

describe("delivery state honesty", () => {
  it("marks Resend as webhook-capable and SMTP as not", () => {
    expect(deliveryWebhookSupportedForProvider("resend")).toBe(true);
    expect(deliveryWebhookSupportedForProvider("smtp")).toBe(false);
    expect(providerAcceptedIsNotDelivered("PROVIDER_ACCEPTED")).toBe(true);
  });
});

describe("inbound email feature gate", () => {
  it("defaults to disabled", () => {
    expect(isEmailInboundEnabled("")).toBe(false);
    expect(isEmailInboundEnabled("false")).toBe(false);
    expect(isEmailInboundEnabled("true")).toBe(true);
  });

  it("parses Resend-style inbound identity without retaining body", () => {
    const identity = parseResendInboundIdentity({
      type: "email.received",
      data: {
        email_id: "msg_123",
        from: "Student <student@example.com>",
        to: ["admissions@issm.in"],
        subject: "Re: Offer",
        text: "SECRET BODY MUST NOT APPEAR",
        headers: [{ name: "In-Reply-To", value: "<prev@resend>" }],
        attachments: [{ filename: "a.pdf" }],
      },
    });
    expect(identity).toEqual(
      expect.objectContaining({
        providerMessageId: "msg_123",
        fromEmail: "student@example.com",
        toEmail: "admissions@issm.in",
        subject: "Re: Offer",
        inReplyTo: "prev@resend",
        hasAttachments: true,
        attachmentCount: 1,
      }),
    );
    const remark = inboundCrmRemark(identity!);
    expect(remark).toMatch(/Inbound email received/);
    expect(remark).not.toMatch(/SECRET BODY/);
  });
});
