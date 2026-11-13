import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  companyContactActions,
  mailtoUrl,
  safeWebsiteUrl,
  whatsAppChatUrl,
} from "@/lib/placement/company-contact";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("company outbound contact links", () => {
  it("builds a WhatsApp chat URL and keeps international numbers intact", () => {
    expect(whatsAppChatUrl("98765 43210")).toBe("https://wa.me/919876543210");
    expect(whatsAppChatUrl("09876543210")).toBe("https://wa.me/919876543210");
    expect(whatsAppChatUrl("+91 98765 43210")).toBe("https://wa.me/919876543210");
    expect(whatsAppChatUrl("+44 7700 900123")).toBe("https://wa.me/447700900123");
    expect(whatsAppChatUrl("0044 7700 900123")).toBe("https://wa.me/447700900123");
    expect(whatsAppChatUrl("")).toBeNull();
    expect(whatsAppChatUrl("123")).toBeNull();
  });

  it("builds a mailto link only for a simple email", () => {
    expect(mailtoUrl(" Priya.Rao@ACME.example ")).toBe("mailto:Priya.Rao@ACME.example");
    expect(mailtoUrl("not-an-email")).toBeNull();
    expect(mailtoUrl("")).toBeNull();
  });

  it("shows only the contact actions that have data", () => {
    const emailOnly = companyContactActions({ email: "priya@acme.example" });
    expect(emailOnly.email?.href).toBe("mailto:priya@acme.example");
    expect(emailOnly.email?.label).toBe("Email priya@acme.example");
    expect(emailOnly.whatsApp).toBeNull();
    expect(emailOnly.website).toBeNull();

    const phoneOnly = companyContactActions({ mobile: "98765 43210" });
    expect(phoneOnly.whatsApp?.href).toBe("https://wa.me/919876543210");
    expect(phoneOnly.whatsApp?.label).toBe("WhatsApp 98765 43210");
    expect(phoneOnly.email).toBeNull();
    expect(phoneOnly.website).toBeNull();

    const websiteOnly = companyContactActions({ website: "example.com" });
    expect(websiteOnly.website?.href).toBe("https://example.com/");
    expect(websiteOnly.website?.label).toBe("Visit website");
    expect(websiteOnly.email).toBeNull();
    expect(websiteOnly.whatsApp).toBeNull();

    const all = companyContactActions({
      email: "priya@acme.example",
      mobile: "+44 7700 900123",
      website: "https://example.com/jobs",
    });
    expect(all.email?.href).toBe("mailto:priya@acme.example");
    expect(all.whatsApp?.href).toBe("https://wa.me/447700900123");
    expect(all.whatsApp?.label).toBe("WhatsApp +44 7700 900123");
    expect(all.website?.href).toBe("https://example.com/jobs");

    const none = companyContactActions({});
    expect(none.email).toBeNull();
    expect(none.whatsApp).toBeNull();
    expect(none.website).toBeNull();
  });

  it("opens hostnames as https and rejects unsafe schemes", () => {
    expect(safeWebsiteUrl("example.com")).toBe("https://example.com/");
    expect(safeWebsiteUrl("https://example.com/jobs")).toBe("https://example.com/jobs");
    expect(safeWebsiteUrl("http://example.com")).toBe("http://example.com/");
    expect(safeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebsiteUrl("data:text/html,hi")).toBeNull();
    expect(safeWebsiteUrl("/placements/companies")).toBeNull();
  });
});

describe("placement sidebar collapse and company quick actions", () => {
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const nav = read("src/components/layout/issm-sidebar-nav.tsx");
  const workspace = read("src/components/placement/company-workspace.tsx");

  it("uses chevrons, local preference, and an expanded default", () => {
    expect(shell).toContain("ChevronLeft");
    expect(shell).toContain("ChevronRight");
    expect(shell).toContain('aria-label={placementsCollapsed ? "Expand sidebar" : "Collapse sidebar"}');
    expect(shell).toContain("issm.placements.sidebarCollapsed");
    expect(shell).toContain("getSidebarCollapsedServerSnapshot");
    expect(shell).toContain("placementsShell ? (");
    expect(shell).not.toContain('title="Collapse"');
    expect(nav).toContain("issm-nav-tip");
    expect(nav).toContain('title={collapsed ? link.label : undefined}');
  });

  it("keeps company quick actions on the existing contact fields", () => {
    const actions = workspace.slice(workspace.indexOf("companyContactActions({"));
    expect(actions.indexOf("actions.email ?")).toBeLessThan(actions.indexOf("actions.whatsApp ?"));
    expect(actions.indexOf("actions.whatsApp ?")).toBeLessThan(actions.indexOf("actions.website ?"));
    expect(workspace).toContain("title={actions.email.label}");
    expect(workspace).toContain("aria-label={actions.email.label}");
    expect(workspace).toContain("title={actions.whatsApp.label}");
    expect(workspace).toContain("title={actions.website.label}");
    expect(workspace).toContain('target="_blank"');
    expect(workspace).toContain('rel="noopener noreferrer"');
    expect(workspace).toContain("contact_person_mobile");
    expect(workspace).toContain("contact_person_email");
    expect(workspace).toMatch(/text-\[var\(--issm-muted\)\]">\u2014<\/span>/);
    expect(workspace).not.toContain("company_email");
    expect(workspace).not.toContain("whatsapp_number");
    const service = read("src/server/services/placement/companies.ts");
    expect(service).toContain("contact_person_email, contact_person_mobile");
    const form = read("src/components/placement/company-form.tsx");
    expect(form).toContain('name="contactPersonEmail"');
    expect(form).toContain('name="contactPersonMobile"');
    expect(form).toContain('name="website"');
    expect(form).toContain('label="HR / Contact Person Name"');
    expect(form).toContain('label="Contact Phone Number"');
    expect(form).toContain('label="Role"');
  });
});
