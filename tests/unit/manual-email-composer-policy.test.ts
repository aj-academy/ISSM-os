import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

describe("diagnostics template seed isolation", () => {
  it("seeds SMTP_LIVE_QA only on explicit queue, never on status page load or full defaults", () => {
    const diagnostics = readFileSync(
      resolve(process.cwd(), "src/server/services/admissions/communications/email-diagnostics.ts"),
      "utf8",
    );
    const defaults = readFileSync(
      resolve(process.cwd(), "src/server/services/admissions/communications/default-templates.ts"),
      "utf8",
    );
    expect(diagnostics).not.toContain("ensureDefaultAdmissionsTemplates");
    expect(diagnostics).toMatch(
      /export async function getEmailDiagnosticsStatus[\s\S]*?^export type QueueEmailDiagnosticInput/m,
    );
    const statusFn = diagnostics.slice(
      diagnostics.indexOf("export async function getEmailDiagnosticsStatus"),
      diagnostics.indexOf("export type QueueEmailDiagnosticInput"),
    );
    expect(statusFn).not.toContain("ensureDiagnosticEmailTemplate");
    const queueFn = diagnostics.slice(diagnostics.indexOf("export async function queueEmailDiagnosticJob"));
    expect(queueFn).toContain("ensureDiagnosticEmailTemplate");
    expect(queueFn).toContain("confirmSend");
    expect(defaults).toContain("export async function ensureDiagnosticEmailTemplate");
    expect(defaults).not.toMatch(
      /ensureDiagnosticEmailTemplate[\s\S]*for \(const template of ADMISSION_DEFAULT_TEMPLATES\)/,
    );
  });
});
