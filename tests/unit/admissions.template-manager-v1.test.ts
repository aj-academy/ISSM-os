import { describe, expect, it } from "vitest";
import {
  ADMISSION_DEFAULT_WHATSAPP_TEMPLATES,
  ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES,
  unknownVariablesInWhatsAppDefaultTemplate,
} from "@/lib/admissions/communications/default-whatsapp-templates";
import {
  buildTemplatePreviewText,
  isMetaApprovedForSend,
  mapMetaGraphTemplateStatus,
  templateRequiresMarketingConsent,
} from "@/lib/admissions/communications/template-manager-policy";
import { evaluateWhatsAppSendGate } from "@/lib/admissions/communications/whatsapp-security";
import { isApprovedWhatsAppTemplateName } from "@/lib/admissions/communications/whatsapp-security";

describe("WhatsApp Template Manager V1 catalog", () => {
  it("prepares exactly 20 WhatsApp templates with Meta-compatible names", () => {
    expect(ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES).toHaveLength(20);
    expect(ADMISSION_DEFAULT_WHATSAPP_TEMPLATES).toHaveLength(20);
    for (const template of ADMISSION_DEFAULT_WHATSAPP_TEMPLATES) {
      expect(isApprovedWhatsAppTemplateName(template.whatsappTemplateName)).toBe(true);
      expect(unknownVariablesInWhatsAppDefaultTemplate(template)).toEqual([]);
      expect(Object.keys(template.variableMap).length).toBeGreaterThan(0);
      expect(template.usageNotes.length).toBeGreaterThan(10);
      expect(template.audienceNotes.length).toBeGreaterThan(10);
    }
  });

  it("classifies promotions as MARKETING and service messages as UTILITY", () => {
    const marketing = ADMISSION_DEFAULT_WHATSAPP_TEMPLATES.filter(
      (t) => t.metaCategory === "MARKETING",
    );
    const utility = ADMISSION_DEFAULT_WHATSAPP_TEMPLATES.filter(
      (t) => t.metaCategory === "UTILITY",
    );
    expect(marketing.length).toBe(7);
    expect(utility.length).toBe(13);
    expect(marketing.every((t) => templateRequiresMarketingConsent(t.metaCategory))).toBe(true);
    expect(utility.every((t) => !templateRequiresMarketingConsent(t.metaCategory))).toBe(true);
  });

  it("reuses existing journey codes instead of inventing duplicates for equivalents", () => {
    const reused = ADMISSION_DEFAULT_WHATSAPP_TEMPLATES.filter((t) => t.reusedExistingCode);
    expect(reused.map((t) => t.code)).toEqual(
      expect.arrayContaining([
        "WA_JOURNEY_NEW_LEAD_ACK",
        "WA_JOURNEY_INCOMPLETE_APPLICATION_REMINDER",
        "WA_JOURNEY_MISSING_DOCUMENT_REMINDER",
        "WA_JOURNEY_INTERVIEW_INVITATION",
        "WA_JOURNEY_INTERVIEW_REMINDER",
        "WA_JOURNEY_APPLICATION_STATUS_UPDATE",
        "WA_JOURNEY_ADMISSION_CONFIRMATION",
      ]),
    );
  });
});

describe("Template Manager Meta status mapping", () => {
  it("never invents approval from unknown Graph values", () => {
    expect(mapMetaGraphTemplateStatus("APPROVED")).toBe("APPROVED");
    expect(mapMetaGraphTemplateStatus("PENDING")).toBe("PENDING");
    expect(mapMetaGraphTemplateStatus("REJECTED")).toBe("REJECTED");
    expect(mapMetaGraphTemplateStatus("weird")).toBeNull();
    expect(isMetaApprovedForSend("DRAFT")).toBe(false);
    expect(isMetaApprovedForSend("APPROVED")).toBe(true);
  });

  it("renders sample preview placeholders for staff", () => {
    const preview = buildTemplatePreviewText(
      "Hello {{applicant_name}} — {{programme_name}} due {{fee_deadline}}",
    );
    expect(preview).toContain("Priya Sharma");
    expect(preview).toContain("MBA");
    expect(preview).toContain("30/06/26");
  });
});

describe("WhatsApp send gate — marketing consent and Meta approval", () => {
  const base = {
    channelEnabled: true,
    liveEnabled: true,
    consentStatus: "GRANTED" as const,
    hasAccessToken: true,
    hasPhoneNumberId: true,
  };

  it("blocks marketing templates without marketing opt-in", () => {
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        metaCategory: "MARKETING",
        marketingConsentStatus: "UNKNOWN",
      }),
    ).toMatchObject({
      allowed: false,
      reason: "MARKETING_CONSENT_REQUIRED",
    });
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        metaCategory: "MARKETING",
        marketingConsentStatus: "GRANTED",
      }).allowed,
    ).toBe(true);
  });

  it("blocks unapproved templates when requireMetaApproved is set", () => {
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        requireMetaApproved: true,
        metaStatus: "DRAFT",
      }),
    ).toMatchObject({
      allowed: false,
      reason: "TEMPLATE_NOT_APPROVED",
    });
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        requireMetaApproved: true,
        metaStatus: "APPROVED",
      }).allowed,
    ).toBe(true);
  });

  it("STOP / OPTED_OUT still blocks utility and marketing", () => {
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        consentStatus: "OPTED_OUT",
        metaCategory: "UTILITY",
      }),
    ).toMatchObject({ allowed: false, reason: "OPTED_OUT" });
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        consentStatus: "GRANTED",
        metaCategory: "MARKETING",
        marketingConsentStatus: "OPTED_OUT",
      }),
    ).toMatchObject({ allowed: false, reason: "OPTED_OUT" });
  });
});
