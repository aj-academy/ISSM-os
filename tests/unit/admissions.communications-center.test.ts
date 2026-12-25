import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import { deriveAdmissionsChrome } from "@/lib/navigation/admissions-chrome";
import {
  EMAIL_AUTOMATION_HREF,
  EMAIL_CAMPAIGNS_HREF,
  WHATSAPP_AUTOMATION_HREF,
  WHATSAPP_CAMPAIGNS_HREF,
  buildCommunicationsRedirect,
} from "@/lib/admissions/communications/center-routes";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Admissions Communications Center navigation", () => {
  it("exposes exactly four Communications children for Lead Ops and hides them from counsellors", () => {
    const counsellor = getAdmissionsNavLinks(false, false, "Counsellor");
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    expect(counsellor.some((l) => l.group === "Communications")).toBe(false);
    const comms = manager.filter((l) => l.group === "Communications");
    expect(comms.map((l) => l.label)).toEqual([
      "Email Campaigns",
      "Email Automation",
      "WhatsApp Campaigns",
      "WhatsApp Automation",
    ]);
    expect(manager.some((l) => l.key === "automation")).toBe(false);
    expect(manager.some((l) => l.key === "email-center")).toBe(false);
    expect(manager.some((l) => l.key === "whatsapp")).toBe(false);
  });

  it("maps canonical and legacy routes onto the four sidebar keys", () => {
    expect(deriveAdmissionsChrome(EMAIL_CAMPAIGNS_HREF).sidebarCurrent).toBe("email-campaigns");
    expect(deriveAdmissionsChrome(EMAIL_AUTOMATION_HREF).sidebarCurrent).toBe("email-automation");
    expect(deriveAdmissionsChrome(WHATSAPP_CAMPAIGNS_HREF).sidebarCurrent).toBe("whatsapp-campaigns");
    expect(deriveAdmissionsChrome(WHATSAPP_AUTOMATION_HREF).sidebarCurrent).toBe("whatsapp-automation");
    expect(deriveAdmissionsChrome("/admissions/whatsapp").sidebarCurrent).toBe("whatsapp-campaigns");
    expect(deriveAdmissionsChrome("/admissions/automation/rules").sidebarCurrent).toBe("email-automation");
  });

  it("preserves query strings on legacy redirects", () => {
    expect(
      buildCommunicationsRedirect(WHATSAPP_CAMPAIGNS_HREF, { c: "abc", q: "riya" }, { tab: "inbox" }),
    ).toBe(`${WHATSAPP_CAMPAIGNS_HREF}?c=abc&q=riya&tab=inbox`);
  });

  it("loads only the active tab services on each Communications page", () => {
    const emailCampaigns = read("src/app/(protected)/admissions/communications/email-campaigns/page.tsx");
    expect(emailCampaigns).toContain('tab === "overview"');
    expect(emailCampaigns).toContain("getEmailCenterOverview");
    expect(emailCampaigns).toContain('channel: "EMAIL"');
    expect(emailCampaigns).toContain('tab === "recipients"');
    expect(emailCampaigns).toContain("CampaignRecipientSelectorLazy");
    expect(emailCampaigns).toContain('tab === "compose"');
    expect(emailCampaigns).toContain("EmailCampaignComposeLazy");

    const emailAutomation = read("src/app/(protected)/admissions/communications/email-automation/page.tsx");
    expect(emailAutomation).toContain('listAutomationRules({ channel: "EMAIL" })');
    expect(emailAutomation).toContain('getAutomationOverviewStatus({ channel: "EMAIL" })');
    expect(emailAutomation).toContain('channel: "EMAIL"');

    const waCampaigns = read("src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx");
    expect(waCampaigns).toContain('tab === "inbox"');
    expect(waCampaigns).toContain("listWhatsAppInbox");
    expect(waCampaigns).toContain('channel: "WHATSAPP"');
    expect(waCampaigns).toContain('tab === "recipients"');
    expect(waCampaigns).toContain("CampaignRecipientSelectorLazy");
    expect(waCampaigns).toContain('tab === "compose"');
    expect(waCampaigns).toContain("WhatsAppCampaignComposeLazy");

    const waAutomation = read("src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx");
    expect(waAutomation).toContain("listWhatsAppJourneys");
    expect(waAutomation).toContain('listAutomationRules({ channel: "WHATSAPP" })');
  });
});
