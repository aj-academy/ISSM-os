import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  estimateWhatsAppBillableMessages,
  whatsappCampaignJobIdempotencyKey,
} from "@/lib/admissions/communications/whatsapp-campaign-policy";
import { evaluateWhatsAppSendGate } from "@/lib/admissions/communications/whatsapp-security";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("WhatsApp campaign policy", () => {
  it("uses a stable idempotency key and billable count without inventing prices", () => {
    expect(whatsappCampaignJobIdempotencyKey("c1", "l1")).toBe("whatsapp-campaign:c1:l1");
    expect(estimateWhatsAppBillableMessages(12)).toEqual({
      billable: 12,
      monetaryEstimate: null,
      pricingNote: "Monetary estimates are shown only when verified Meta pricing is configured.",
    });
  });

  it("keeps the live kill switch closed", () => {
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
    expect(gate.allowed === false && gate.reason).toBe("LIVE_KILL_SWITCH");
  });
});

describe("WhatsApp campaign wiring", () => {
  it("reuses Cloud API templates and does not introduce another gateway", () => {
    const service = read("src/server/services/admissions/communications/whatsapp-campaigns.ts");
    const page = read("src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    expect(service).toContain("evaluateWhatsAppSendGate");
    expect(service).toContain("liveEnabled");
    expect(service).not.toContain("twilio");
    expect(page).toContain("WhatsAppCampaignCompose");
    expect(page).toContain("WhatsAppInboxWorkspace");
    expect(worker).toContain("drainQueuedWhatsAppCampaigns");
    const migration = read("supabase/migrations/20261225143000_admissions_whatsapp_campaigns.sql");
    const grants = read("supabase/migrations/20261225170000_admissions_whatsapp_campaign_service_role_grants.sql");
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(migration).toContain("live_enabled remains an institution kill switch");
    expect(migration).toContain("grant select, insert, update on table public.admission_whatsapp_campaigns to authenticated");
    expect(migration).not.toContain("live_enabled = true");
    expect(grants).toContain("grant select, update on table public.admission_whatsapp_campaigns to service_role");
    expect(grants).not.toContain("to authenticated");
    expect(grants).not.toContain("disable row level security");
    expect(allowlist).toContain("20261225143000_admissions_whatsapp_campaigns.sql");
    expect(allowlist).toContain("20261225170000_admissions_whatsapp_campaign_service_role_grants.sql");
  });
});
