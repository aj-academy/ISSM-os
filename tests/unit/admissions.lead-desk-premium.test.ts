import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("admissions premium Lead Desk", () => {
  const workspace = read("src/components/admissions/leads-workspace.tsx");
  const contacts = read("src/components/admissions/lead-list-contact-actions.tsx");

  it("keeps Prompt 04 filter integration", () => {
    expect(workspace).toContain("AdmissionsLeadsFilterPanel");
    expect(workspace).toContain("AdmissionsFilterSearch");
    expect(workspace).toContain("AdmissionsFilterTrigger");
    expect(workspace).toContain("AdmissionsFilterChips");
    expect(workspace).toContain("Clear all");
  });

  it("uses direct tel: calling with copy fallback and does not route Call to #lead-calls", () => {
    expect(contacts).toContain("tel:");
    expect(contacts).toContain('"PHONE"');
    expect(contacts).toContain("Copy");
    expect(contacts).toMatch(/does not mark the call completed|opens phone dialer/i);
    expect(workspace).toContain("LeadListContactActions");
    expect(workspace).not.toContain('href={`/admissions/leads/${lead.id}#lead-calls`}');
  });

  it("preserves WhatsApp and email open logging without fake send", () => {
    expect(contacts).toContain("whatsappHref");
    expect(contacts).toContain("mailto:");
    expect(contacts).toContain("WHATSAPP");
    expect(contacts).toContain("EMAIL");
    expect(contacts).toContain("onWhatsAppCompose");
    expect(contacts).not.toMatch(/Send WhatsApp message|Message sent/i);
    expect(whatsappHref("+91 98765 43210")).toContain("wa.me");
  });

  it("ships dedicated mobile cards with icon actions and Open Profile", () => {
    expect(workspace).toContain('layout="icons"');
    expect(workspace).toContain("Open Profile");
    expect(workspace).toContain("Quick View");
    expect(workspace).toContain("min-[1025px]:hidden");
    expect(workspace).toContain("Next follow-up:");
  });

  it("formats tel and WhatsApp hrefs safely", () => {
    expect(telHref("+91 98765 43210")).toBe("tel:+919876543210");
    expect(telHref("")).toBeNull();
    expect(whatsappHref("+91 98765 43210")).toBe("https://wa.me/919876543210");
    expect(whatsappHref("9876543210")).toBe("https://wa.me/919876543210");
    expect(whatsappHref("+91 98765 43210", "Hi")).toBe("https://wa.me/919876543210?text=Hi");
    expect(whatsappHref("abc")).toBeNull();
  });

  it("documents the audit", () => {
    const audit = read("docs/admissions/PROMPT_06_LEAD_DESK_AUDIT.md");
    expect(audit).toContain("REDESIGN");
    expect(audit).toContain("tel:");
    expect(audit).toContain("DEFER");
  });
});
