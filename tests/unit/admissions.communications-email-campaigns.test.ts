import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canCancelEmailCampaign,
  canPauseEmailCampaign,
  canResumeEmailCampaign,
  emailCampaignJobIdempotencyKey,
  nextEmailCampaignStatusAfterEnqueue,
} from "@/lib/admissions/communications/email-campaign-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("email campaign policy", () => {
  it("builds a stable per-lead idempotency key", () => {
    expect(emailCampaignJobIdempotencyKey("camp-1", "lead-9")).toBe("email-campaign:camp-1:lead-9");
  });

  it("keeps enqueue bounded and supports pause, resume, and cancel", () => {
    expect(nextEmailCampaignStatusAfterEnqueue({ remaining: 12, scheduledFor: null })).toBe("QUEUING");
    expect(
      nextEmailCampaignStatusAfterEnqueue({
        remaining: 0,
        scheduledFor: "2099-01-01T00:00:00.000Z",
        nowIso: "2026-12-25T00:00:00.000Z",
      }),
    ).toBe("SCHEDULED");
    expect(canPauseEmailCampaign("SENDING")).toBe(true);
    expect(canResumeEmailCampaign("PAUSED")).toBe(true);
    expect(canCancelEmailCampaign("SCHEDULED")).toBe(true);
    expect(canCancelEmailCampaign("COMPLETED")).toBe(false);
  });
});

describe("email campaign wiring", () => {
  it("queues individual jobs through the existing worker and revalidates consent", () => {
    const service = read("src/server/services/admissions/communications/email-campaigns.ts");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    const api = read("src/app/api/admissions/communications/email-campaigns/route.ts");
    expect(service).toContain("PROMOTIONAL");
    expect(service).toContain("evaluateOutboundConsent");
    expect(service).toContain("EMAIL_CAMPAIGN_ENQUEUE_BATCH");
    expect(service).toContain('.in("id", leadIds)');
    expect(service).toContain("email-campaign-test:");
    expect(worker).toContain("drainQueuedEmailCampaigns");
    expect(worker).toContain("email-campaign:");
    expect(api).toContain("queueEmailCampaign");
    expect(api).not.toContain("sendCommunicationEmail");
    expect(service).toContain("email-campaign-test:");
    expect(service).toContain("CUSTOM_EMAIL");
    expect(service).toContain("TRANSACTIONAL");
    const compose = read("src/components/admissions/communications/email-campaign-compose.tsx");
    expect(compose).toContain("disabled={!canSend}");
    expect(compose).toContain('channel="EMAIL"');
    expect(compose).toContain('action: "workspace"');
    expect(compose).toContain("Send test to me");
    const consentStore = read("src/server/services/email/consent-store.ts");
    expect(consentStore).toContain("email_normalized.eq.");
    expect(consentStore).toContain("lead_id.eq.");
  });
});
