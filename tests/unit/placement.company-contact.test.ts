import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mailtoUrl, safeWebsiteUrl, whatsAppChatUrl } from "@/lib/placement/company-contact";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("company outbound contact links", () => {
  it("builds a WhatsApp chat URL without adding a country code", () => {
    expect(whatsAppChatUrl("98765 43210")).toBe("https://wa.me/9876543210");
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
    expect(workspace).toContain("whatsAppChatUrl");
    expect(workspace).toContain("mailtoUrl");
    expect(workspace).toContain("safeWebsiteUrl");
    expect(workspace).toContain('title="WhatsApp"');
    expect(workspace).toContain('title="Email"');
    expect(workspace).toContain('title="Website"');
    expect(workspace).toContain('rel="noopener noreferrer"');
    expect(workspace).toContain("contact_person_mobile");
    expect(workspace).toContain("contact_person_email");
    expect(workspace).not.toContain("company_email");
    expect(workspace).not.toContain("whatsapp_number");
  });
});
