import { describe, expect, it } from "vitest";
import {
  assertMessageClassAllowed,
  defaultMessageClassForOrigin,
} from "@/lib/email/message-class";
import {
  isAllowedManualAttachment,
  parseRecipientList,
  sanitizeManualEmailHtml,
  validateManualComposerInput,
} from "@/lib/email/manual-composer-policy";
import {
  ADMISSION_DEFAULT_AUTOMATION_RULES,
} from "@/lib/admissions/communications/default-automation-rules";
import {
  ADMISSION_DEFAULT_TEMPLATES,
  unknownVariablesInDefaultTemplate,
} from "@/lib/admissions/communications/default-templates";

describe("manual email composer policy", () => {
  it("parses To/CC/BCC and validates send-ready input", () => {
    expect(parseRecipientList("a@example.com, b@example.com")).toEqual([
      "a@example.com",
      "b@example.com",
    ]);
    const ok = validateManualComposerInput({
      to: "student@example.com",
      cc: "cc@example.com",
      bcc: "bcc@example.com",
      subject: "Follow-up",
      bodyText: "Hello",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.cc).toEqual(["cc@example.com"]);
      expect(ok.bcc).toEqual(["bcc@example.com"]);
    }
    const bad = validateManualComposerInput({
      to: "not-an-email",
      subject: "",
      bodyText: "",
    });
    expect(bad.ok).toBe(false);
  });

  it("rejects disallowed attachments and strips dangerous HTML", () => {
    expect(
      isAllowedManualAttachment({ contentType: "application/pdf", sizeBytes: 1000 }).ok,
    ).toBe(true);
    expect(
      isAllowedManualAttachment({ contentType: "application/x-msdownload", sizeBytes: 100 }).ok,
    ).toBe(false);
    expect(sanitizeManualEmailHtml('<p onclick="alert(1)">Hi</p><script>x()</script>')).toBe(
      "<p>Hi</p>",
    );
  });

  it("keeps promotional mail consent-gated", () => {
    expect(defaultMessageClassForOrigin("AUTOMATIC")).toBe("TRANSACTIONAL");
    expect(
      assertMessageClassAllowed({
        messageClass: "PROMOTIONAL",
        marketingConsentGranted: null,
      }).ok,
    ).toBe(false);
    expect(
      assertMessageClassAllowed({
        messageClass: "PROMOTIONAL",
        marketingConsentGranted: true,
      }).ok,
    ).toBe(true);
  });
});

describe("enquiry acknowledgement defaults", () => {
  it("ships LEAD_CREATED enquiry ack, MANUAL_CUSTOM_EMAIL shell, and SMTP_LIVE_QA diagnostic", () => {
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.some(
        (rule) =>
          rule.key === "LEAD_CREATED:EMAIL:LEAD" &&
          rule.templateCode === "ENQUIRY_ACKNOWLEDGEMENT" &&
          rule.recipientType === "LEAD",
      ),
    ).toBe(true);
    const ack = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "ENQUIRY_ACKNOWLEDGEMENT");
    const custom = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "MANUAL_CUSTOM_EMAIL");
    const diagnostic = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "SMTP_LIVE_QA");
    expect(ack).toBeTruthy();
    expect(custom).toBeTruthy();
    expect(diagnostic).toBeTruthy();
    expect(unknownVariablesInDefaultTemplate(ack!)).toEqual([]);
    expect(unknownVariablesInDefaultTemplate(custom!)).toEqual([]);
    expect(unknownVariablesInDefaultTemplate(diagnostic!)).toEqual([]);
  });
});
