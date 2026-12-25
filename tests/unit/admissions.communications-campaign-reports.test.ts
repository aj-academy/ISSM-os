import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  campaignJobIdempotencyPrefix,
  campaignOutcomeCounts,
  emptyCampaignReportJobCounts,
  isRecordedEmailBounce,
} from "@/lib/admissions/communications/campaign-report-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("campaign report policy", () => {
  it("scopes job lookup to the campaign idempotency prefix", () => {
    expect(campaignJobIdempotencyPrefix("EMAIL", "camp-1")).toBe("email-campaign:camp-1:");
    expect(campaignJobIdempotencyPrefix("WHATSAPP", "camp-2")).toBe("whatsapp-campaign:camp-2:");
  });

  it("does not invent reply counts and only counts stored bounce messages", () => {
    expect(emptyCampaignReportJobCounts("EMAIL").replied).toBeNull();
    expect(emptyCampaignReportJobCounts("WHATSAPP").bounced).toBeNull();
    expect(
      isRecordedEmailBounce({
        status: "FAILED",
        lastErrorMessage: "Provider reported a hard bounce.",
      }),
    ).toBe(true);
    expect(isRecordedEmailBounce({ status: "SENT", lastErrorMessage: null })).toBe(false);
  });

  it("counts successful and failed recipients even when every job failed", () => {
    expect(campaignOutcomeCounts([{ status: "FAILED" }, { status: "FAILED" }])).toEqual({
      successful: 0,
      failed: 2,
    });
    expect(
      campaignOutcomeCounts([{ status: "SENT" }, { status: "DELIVERED" }, { status: "FAILED" }]),
    ).toEqual({ successful: 2, failed: 1 });
  });
});

describe("campaign report wiring", () => {
  it("loads reports on demand with redacted addresses and Lead Ops authorization", () => {
    const service = read("src/server/services/admissions/communications/campaign-reports.ts");
    const emailApi = read("src/app/api/admissions/communications/email-campaigns/route.ts");
    const whatsappApi = read("src/app/api/admissions/communications/whatsapp-campaigns/route.ts");
    expect(service).toContain("requireAdmissionsLeadOpsManager");
    expect(service).toContain("recipient_address_redacted");
    expect(service).not.toContain("deliveryRate");
    expect(emailApi).toContain('action === "report"');
    expect(whatsappApi).toContain('action === "report"');
    const emailCompose = read("src/components/admissions/communications/email-campaign-compose.tsx");
    const whatsappCompose = read("src/components/admissions/communications/whatsapp-campaign-compose.tsx");
    const panel = read("src/components/admissions/communications/campaign-report-panel.tsx");
    expect(emailCompose).toContain("successful ${campaign.successful_count ?? 0} · failed ${campaign.failed_count ?? 0}");
    expect(whatsappCompose).toContain("successful ${campaign.successful_count ?? 0} · failed ${campaign.failed_count ?? 0}");
    expect(panel).toContain("Successful {report.jobs.sent + report.jobs.delivered + report.jobs.read} · failed {report.jobs.failed}");
  });
});
