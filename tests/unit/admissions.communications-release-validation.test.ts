import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import {
  EMAIL_AUTOMATION_HREF,
  EMAIL_CAMPAIGNS_HREF,
  WHATSAPP_AUTOMATION_HREF,
  WHATSAPP_CAMPAIGNS_HREF,
  buildCommunicationsRedirect,
} from "@/lib/admissions/communications/center-routes";
import { renderTemplate } from "@/lib/admissions/communications/policy";
import {
  canCancelEmailCampaign,
  emailCampaignJobIdempotencyKey,
} from "@/lib/admissions/communications/email-campaign-policy";
import { whatsappCampaignJobIdempotencyKey } from "@/lib/admissions/communications/whatsapp-campaign-policy";
import { evaluateWhatsAppSendGate } from "@/lib/admissions/communications/whatsapp-security";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Communications release validation", () => {
  it("keeps exactly four Communications routes and legacy redirects", () => {
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    expect(manager.filter((link) => link.group === "Communications").map((link) => link.href)).toEqual([
      EMAIL_CAMPAIGNS_HREF,
      EMAIL_AUTOMATION_HREF,
      WHATSAPP_CAMPAIGNS_HREF,
      WHATSAPP_AUTOMATION_HREF,
    ]);
    expect(read("src/app/(protected)/admissions/email-center/page.tsx")).toContain("EMAIL_CAMPAIGNS_HREF");
    expect(read("src/app/(protected)/admissions/whatsapp/page.tsx")).toContain("WHATSAPP_CAMPAIGNS_HREF");
    expect(
      buildCommunicationsRedirect(EMAIL_CAMPAIGNS_HREF, { q: "ada" }, { tab: "history" }),
    ).toBe(`${EMAIL_CAMPAIGNS_HREF}?q=ada&tab=history`);
    for (const page of [
      "src/app/(protected)/admissions/communications/email-campaigns/page.tsx",
      "src/app/(protected)/admissions/communications/email-automation/page.tsx",
      "src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx",
      "src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx",
    ]) {
      const source = read(page);
      expect(source).toContain("CommunicationsShell");
      expect(source).toContain("AdmissionsPageHeader");
      expect(source).not.toContain("max-w-6xl");
    }
  });

  it("renders templates, keeps campaign idempotency, and refuses live WhatsApp", () => {
    expect(renderTemplate("Hello {{lead_name}}", { lead_name: "Ada" })).toBe("Hello Ada");
    expect(emailCampaignJobIdempotencyKey("c1", "l1")).toBe("email-campaign:c1:l1");
    expect(whatsappCampaignJobIdempotencyKey("c1", "l1")).toBe("whatsapp-campaign:c1:l1");
    expect(canCancelEmailCampaign("SCHEDULED")).toBe(true);
    const gate = evaluateWhatsAppSendGate({
      channelEnabled: true,
      liveEnabled: false,
      consentStatus: "GRANTED",
      hasAccessToken: true,
      hasPhoneNumberId: true,
      requireMetaApproved: true,
      metaStatus: "APPROVED",
    });
    expect(gate.allowed).toBe(false);
  });

  it("preserves lead history, reminder cancellation, webhooks, and REAL/TEST isolation", () => {
    const leadPage = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
    const selector = read("src/server/services/admissions/communications/recipient-selector.ts");
    const reminders = read("src/server/services/admissions/communications/reminders.ts");
    const jobs = read("src/server/services/admissions/communications/jobs.ts");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    const leadsPage = read("src/app/(protected)/admissions/leads/page.tsx");
    expect(leadPage).toContain("listStudentRecordCommunicationHistory");
    expect(selector).toContain("applyLeadReadAccess");
    expect(selector).toContain("scope_id");
    expect(reminders).toContain("cancelReminder");
    expect(jobs).toContain("updateJobDeliveryStatus");
    expect(jobs).toContain("applyEmailJobDeliveryStatus");
    expect(worker).toContain("email-campaign:");
    expect(leadsPage).not.toContain("listEmailCampaigns");
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(allowlist).toContain("20261225120000_admissions_communication_recipient_snapshots.sql");
    expect(allowlist).toContain("20261225133000_admissions_email_campaigns.sql");
    expect(allowlist).toContain("20261225160000_admissions_campaign_service_role_grants.sql");
    expect(allowlist).toContain("20261225143000_admissions_whatsapp_campaigns.sql");
    expect(allowlist).toContain("20261225170000_admissions_whatsapp_campaign_service_role_grants.sql");
    const grants = read("supabase/migrations/20261225160000_admissions_campaign_service_role_grants.sql");
    expect(grants).toContain("grant select, update on table public.admission_email_campaigns to service_role");
    expect(grants).toContain("grant select on table public.admission_communication_recipient_snapshot_rows to service_role");
    expect(grants).not.toContain("to authenticated");
    expect(grants).not.toContain("disable row level security");
  });
});
