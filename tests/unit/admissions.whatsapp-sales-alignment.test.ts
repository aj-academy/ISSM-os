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

    expect(counsellor.some((l) => l.key === "whatsapp-campaigns")).toBe(false);
    expect(manager.some((l) => l.href === "/admissions/communications/whatsapp-campaigns")).toBe(true);
    expect(admin.some((l) => l.label === "WhatsApp Campaigns")).toBe(true);
  });

  it("keeps automation WhatsApp ops surfaces for Lead Ops nav profiles", () => {
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    const keys = manager.map((l) => l.key);
    expect(keys).toContain("whatsapp-automation");
    expect(keys).toContain("email-automation");
  });

  it("Lead Desk uses wa.me and tel: contact actions (not profile navigation for Call)", () => {
    const desk = read("src/components/admissions/leads-workspace.tsx");
    const contacts = read("src/components/admissions/lead-list-contact-actions.tsx");
    // Desk Actions column is Dashboard/Convert/Delete; dialler helpers remain for Lead Dashboard / post-call host.
    expect(desk).toContain("LeadDeskRowActions");
    expect(desk).not.toMatch(/href=\{`\/admissions\/leads\/\$\{lead\.id\}#lead-calls`\}/);
    expect(contacts).toContain("whatsappHref");
    expect(contacts).toContain("telHref");
    expect(contacts).toContain("writeLeadPostCallPending");
    expect(desk).toContain("LeadListPostCallHost");
    const postCall = read("src/components/admissions/lead-list-call-outcome-modal.tsx");
    expect(postCall).toContain('label="Call outcome"');
    expect(postCall).toContain('label="Notes"');
    expect(postCall).toContain('label="Lead status"');
    expect(postCall).toContain('label="Priority"');
    expect(postCall).toContain("logLeadListCallOutcomeAction");
    expect(postCall).not.toContain("Primary objection");
    expect(postCall).not.toContain("Schedule follow-up");
    expect(postCall).not.toContain("Lead stage");
    const crmActions = read("src/server/actions/admissions-crm.ts");
    expect(crmActions).toContain("logLeadListCallOutcomeAction");
    expect(crmActions).toContain("if (!options?.clientManaged)");
  });

  it("Lead Profile external WhatsApp is labeled Open WhatsApp and inbox is Lead Ops only", () => {
    const profile = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(profile).toContain("admissionsWhatsAppChatUrl");
    expect(profile).toContain("admissionsTelHref");
    expect(profile).toContain("LeadCommunicationComposerShell");
    expect(read("src/components/admissions/lead-communication-composer-shell.tsx")).toContain(
      "Open WhatsApp",
    );
    expect(profile).toContain("canManageLeadOps && whatsappInboxSummary");
    expect(profile).toContain("WhatsAppManualComposer");
    expect(profile).toContain("canManageLeadOps");
    expect(profile).toContain("templateWhatsAppOpen");
    expect(profile).not.toContain("Open wa.me");
  });

  it("native inbox page and services require Lead Ops (server-side)", () => {
    const page = read("src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx");
    const legacy = read("src/app/(protected)/admissions/whatsapp/page.tsx");
    const inbox = read("src/server/services/admissions/communications/whatsapp-inbox.ts");
    const jobs = read("src/server/services/admissions/communications/jobs.ts");
    expect(page).toContain("!ctx.canManageLeadOps");
    expect(page).toContain("WhatsApp inbox is restricted to Admissions Lead Ops");
    expect(legacy).toContain("redirectLegacyCommunicationsRoute");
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
