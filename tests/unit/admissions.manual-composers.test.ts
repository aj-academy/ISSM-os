import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { whatsappHref } from "@/lib/admissions/lead-contact-hrefs";
import {
  isAllowedManualAttachment,
  parseRecipientList,
  validateManualComposerInput,
} from "@/lib/email/manual-composer-policy";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("manual WhatsApp and email composers", () => {
  it("encodes WhatsApp click-to-chat text without claiming file attach", () => {
    expect(whatsappHref("+91 98765 43210")).toBe("https://wa.me/919876543210");
    expect(whatsappHref("+91 98765 43210", "Hello there")).toBe(
      "https://wa.me/919876543210?text=Hello%20there",
    );
    const shell = read("src/components/admissions/lead-communication-composer-shell.tsx");
    expect(shell).toContain("Open WhatsApp");
    expect(shell).toContain("whatsappHref");
    expect(shell).not.toContain("Business messaging is not configured");
    expect(shell).not.toContain("Send unavailable");
    expect(shell).toContain("Files are not sent through wa.me");
    expect(shell).toContain("Share file");
  });

  it("wires personal WhatsApp composer from Lead Desk and Profile", () => {
    const desk = read("src/components/admissions/leads-workspace.tsx");
    const profile = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(desk).toContain("mobile={composeLead?.mobile ?? \"\"}");
    expect(desk).toContain("onOpenWhatsApp");
    expect(profile).toContain("mobile={lead.mobile}");
    expect(profile).toContain('onOpenWhatsApp={() => logChannel("WHATSAPP")}');
    expect(profile).not.toContain("providerConfigured={whatsAppProviderConfigured}");
  });

  it("exposes manual email compose fields and keeps template mode", () => {
    const email = read("src/components/admissions/student-email-composer.tsx");
    expect(email).toContain("Compose email");
    expect(email).toContain("Approved template");
    expect(email).toContain("queueManualStudentRecordEmailAction");
    expect(email).toContain('label="CC"');
    expect(email).toContain('label="BCC"');
    expect(email).toContain("File attachments");
    expect(email).toContain("canWriteCustom");
  });

  it("validates manual email recipients and attachments", () => {
    expect(parseRecipientList("a@issm.edu, b@issm.edu")).toEqual(["a@issm.edu", "b@issm.edu"]);
    const ok = validateManualComposerInput({
      to: "student@issm.edu",
      cc: "ops@issm.edu",
      subject: "Payment reminder",
      bodyText: "Please complete the fee.",
    });
    expect(ok.ok).toBe(true);
    const bad = validateManualComposerInput({
      to: "",
      subject: "",
      bodyText: "",
    });
    expect(bad.ok).toBe(false);
    expect(isAllowedManualAttachment({ contentType: "application/pdf", sizeBytes: 1024 }).ok).toBe(
      true,
    );
    expect(isAllowedManualAttachment({ contentType: "application/zip", sizeBytes: 10 }).ok).toBe(
      false,
    );
  });
});
