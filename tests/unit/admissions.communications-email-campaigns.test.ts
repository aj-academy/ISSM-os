import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canCancelEmailCampaign,
  canPauseEmailCampaign,
  canResumeEmailCampaign,
  emailCampaignIdFromJobKey,
  emailCampaignJobIdempotencyKey,
  isEmailCampaignJobOpen,
  nextEmailCampaignStatusAfterEnqueue,
  nextEmailCampaignStatusAfterJobs,
  summarizeEmailCampaignJobs,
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

  it("completes a campaign after every recipient job reaches a terminal state", () => {
    const campaignId = "8ed15a22-63a6-492a-a853-800ee35f9ffa";
    expect(emailCampaignIdFromJobKey(`email-campaign:${campaignId}:0a4638d0-b15a-4dc5-ba4c-1205063568b5`)).toBe(
      campaignId,
    );
    expect(emailCampaignIdFromJobKey("email-campaign-test:staff:1")).toBeNull();
    expect(isEmailCampaignJobOpen({ status: "FAILED", nextAttemptAt: null })).toBe(false);
    expect(isEmailCampaignJobOpen({ status: "FAILED", nextAttemptAt: "2026-12-25T17:00:00.000Z" })).toBe(true);
    expect(
      summarizeEmailCampaignJobs([
        { status: "FAILED", nextAttemptAt: null },
        { status: "SENT" },
      ]),
    ).toEqual({ queued: 2, open: 0, sent: 1, failed: 1, cancelled: 0, skipped: 0 });
    expect(
      nextEmailCampaignStatusAfterJobs({
        currentStatus: "SENDING",
        remainingToEnqueue: 0,
        openJobCount: 0,
        scheduledFor: null,
      }),
    ).toBe("COMPLETED");
    expect(
      nextEmailCampaignStatusAfterJobs({
        currentStatus: "SENDING",
        remainingToEnqueue: 0,
        openJobCount: 1,
        scheduledFor: null,
      }),
    ).toBe("SENDING");
    expect(
      nextEmailCampaignStatusAfterJobs({
        currentStatus: "PAUSED",
        remainingToEnqueue: 0,
        openJobCount: 0,
        scheduledFor: null,
      }),
    ).toBeNull();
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
    expect(worker).toContain("reconcileEmailCampaignProgress");
    expect(worker).toContain("email-campaign:");
    expect(service).toContain("reconcileEmailCampaignProgress");
    expect(service).toContain("nextEmailCampaignStatusAfterJobs");
    expect(read("src/lib/admissions/communications/email-campaign-policy.ts")).toContain('return "COMPLETED"');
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
