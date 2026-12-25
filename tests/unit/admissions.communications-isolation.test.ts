import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Communications page-level isolation", () => {
  it("does not load campaign services from login, dashboard, or Lead Desk pages", () => {
    const login = read("src/app/(auth)/login/page.tsx");
    const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
    const leads = read("src/app/(protected)/admissions/leads/page.tsx");
    for (const source of [login, dashboard, leads]) {
      expect(source).not.toContain("email-campaigns");
      expect(source).not.toContain("whatsapp-campaigns");
      expect(source).not.toContain("recipient-selector");
      expect(source).not.toContain("listEmailCampaigns");
      expect(source).not.toContain("getWhatsAppCampaignWorkspace");
      expect(source).not.toContain("CampaignRecipientSelector");
    }
  });

  it("loads only the active Communications tab and keeps campaign drains on the existing worker", () => {
    const email = read("src/app/(protected)/admissions/communications/email-campaigns/page.tsx");
    const whatsapp = read("src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx");
    const worker = read("src/app/api/internal/admissions-communication-worker/route.ts");
    expect(email).toContain('tab === "overview"');
    expect(email).toContain('tab === "compose"');
    expect(email).not.toContain("getWhatsAppOpsDashboard");
    expect(whatsapp).toContain('tab === "inbox"');
    expect(whatsapp).not.toContain("getEmailCenterOverview");
    expect(worker).toContain("processClaimedJobs");
    const emailAutomation = read("src/app/(protected)/admissions/communications/email-automation/page.tsx");
    const whatsappAutomation = read("src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx");
    expect(emailAutomation).toContain('getAutomationOverviewStatus({ channel: "EMAIL" })');
    expect(emailAutomation).not.toContain("listWhatsAppJourneys");
    expect(whatsappAutomation).not.toContain("getEmailCenterOverview");
    expect(whatsappAutomation).toContain('listAutomationRules({ channel: "WHATSAPP" })');
    expect(email).toContain('ensureDefaultCommunicationChannels({ channel: "EMAIL" })');
    expect(email).toContain('listCommunicationTemplates({ channel: "EMAIL" })');
    expect(whatsapp).toContain('ensureDefaultCommunicationChannels({ channel: "WHATSAPP" })');
    expect(whatsapp).toContain('listCommunicationTemplates({ channel: "WHATSAPP" })');
    expect(emailAutomation).toContain('listCommunicationTemplates({ channel: "EMAIL" })');
    expect(whatsappAutomation).toContain('listCommunicationTemplates({ channel: "WHATSAPP" })');
    expect(email).not.toContain("WHATSAPP");
    expect(emailAutomation).not.toContain("WHATSAPP");
    expect(whatsapp).not.toContain('channel: "EMAIL"');
    expect(whatsappAutomation).not.toContain('channel: "EMAIL"');
  });
});
