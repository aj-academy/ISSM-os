import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";

const root = process.cwd();

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8");
}

describe("WhatsApp sales vs automation product alignment", () => {
  it("hides native WhatsApp inbox from counsellor nav; keeps it for Lead Ops profiles", () => {
    const counsellor = getAdmissionsNavLinks(false, false, "Counsellor");
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    const admin = getAdmissionsNavLinks(true, true, "Admissions Admin");

    expect(counsellor.some((l) => l.key === "whatsapp")).toBe(false);
    expect(manager.some((l) => l.href === "/admissions/whatsapp")).toBe(true);
    expect(admin.some((l) => l.label.toLowerCase().includes("inbox"))).toBe(true);
  });

  it("keeps automation WhatsApp ops surfaces for Lead Ops nav profiles", () => {
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    const keys = manager.map((l) => l.key);
    // Automation group remains available to managers/admins
    expect(keys).toContain("automation");
  });

  it("Lead Desk uses normalized wa.me and tel: (not profile navigation for Call)", () => {
    const desk = read("src/components/admissions/leads-workspace.tsx");
    expect(desk).toContain("admissionsWhatsAppChatUrl");
    expect(desk).toContain("admissionsTelHref");
    expect(desk).toContain("Open WhatsApp");
    expect(desk).not.toMatch(/href=\{`\/admissions\/leads\/\$\{lead\.id\}#lead-calls`\}/);
    expect(desk).toMatch(/href=\{tel\}/);
  });

  it("Lead Profile external WhatsApp is labeled Open WhatsApp and inbox is Lead Ops only", () => {
    const profile = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(profile).toContain("admissionsWhatsAppChatUrl");
    expect(profile).toContain("Open WhatsApp");
    expect(profile).toContain("canManageLeadOps && whatsappInboxSummary");
    expect(profile).toContain("WhatsAppManualComposer");
    expect(profile).toMatch(/canManageLeadOps \? \(\s*<WhatsAppManualComposer/);
    expect(profile).not.toContain("Open wa.me");
  });

  it("native inbox page and services require Lead Ops (server-side)", () => {
    const page = read("src/app/(protected)/admissions/whatsapp/page.tsx");
    const inbox = read("src/server/services/admissions/communications/whatsapp-inbox.ts");
    const jobs = read("src/server/services/admissions/communications/jobs.ts");
    expect(page).toContain("!ctx.canManageLeadOps");
    expect(page).toContain("WhatsApp inbox is restricted to Admissions Lead Ops");
    expect(inbox).toContain("requireAdmissionsLeadOpsManager");
    expect(inbox).not.toContain("requireAdmissionsLeadsWriter");
    expect(jobs).toContain("WhatsApp Cloud API sends require Lead Ops access");
  });

  it("webhook and ops backend files remain present (inbox UI hide must not delete infra)", () => {
    expect(read("src/app/api/webhooks/admissions/whatsapp/[institutionId]/route.ts")).toContain(
      "verifyMetaSignature",
    );
    expect(read("src/server/services/admissions/communications/whatsapp-ops.ts")).toContain(
      "getWhatsAppOpsDashboard",
    );
    expect(read("src/server/services/admissions/communications/whatsapp-inbound.ts").length).toBeGreaterThan(
      100,
    );
  });
});
