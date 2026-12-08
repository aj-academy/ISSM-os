import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_INTAKE_PROCESSING_STALE_SECONDS,
  describeIntakeReceiptDisposition,
  isAutoRetryableIntakeResult,
} from "@/lib/admissions/intake-policy";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { ISSM_DISPLAY_TIME_ZONE } from "@/lib/datetime/display-format";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Collegedunia intake latency + timestamp presentation", () => {
  it("keeps PROCESSING stale reclaim at 180 seconds", () => {
    expect(ADMISSION_INTAKE_PROCESSING_STALE_SECONDS).toBe(180);
    const processing = {
      result: "PROCESSING",
      retry_eligible: true,
      attempt_number: 1,
      last_attempt_at: new Date(0).toISOString(),
    };
    expect(
      describeIntakeReceiptDisposition(processing, {
        manual: false,
        now: 179_000,
      }),
    ).toBe("IN_FLIGHT");
    expect(
      describeIntakeReceiptDisposition(processing, {
        manual: false,
        now: 181_000,
      }),
    ).toBe("CLAIMABLE");
  });

  it("awaits one durable reclaim for retryable sync failures without recursion", () => {
    const source = read("src/server/services/admissions/lead-intake.ts");
    expect(source).toContain("reclaimRetryableIntakeReceipt");
    expect(source).not.toContain("after(work)");
    expect(source).toContain("deferred: true");
    expect(source).toContain("!options.deferred");
    expect(source).toContain("isAutoRetryableIntakeResult(result.result)");
    expect(isAutoRetryableIntakeResult("FAILED")).toBe(true);
    expect(isAutoRetryableIntakeResult("CREATED")).toBe(false);
  });

  it("ungates intake-only recovery while keeping vendor email workers gated", () => {
    const workflow = read(".github/workflows/admissions-workers.yml");
    expect(workflow).toContain("name: Intake worker");
    expect(workflow).not.toContain("name: Intake worker (gated)");
    expect(workflow).toContain("name: Vendor acknowledgement worker (gated)");
    expect(workflow).toContain("name: Academics email worker (gated)");
    const intakeIf = workflow
      .split(/\r?\n/)
      .find((line, index, lines) =>
        lines[index - 1]?.includes("name: Intake worker") && line.trim().startsWith("if:"),
      );
    expect(intakeIf).toContain("steps.guard.outputs.skip != 'true'");
    expect(intakeIf).not.toContain("ENABLE_INTAKE_AND_EMAIL_WORKERS");
    expect(workflow).toContain("vars.ENABLE_INTAKE_AND_EMAIL_WORKERS == 'true'");

    const intakeRoute = read("src/app/api/internal/admissions-intake-worker/route.ts");
    expect(intakeRoute).toContain("processPendingIntakeReceipts");
    expect(intakeRoute).not.toContain("processVendorAcknowledgementQueue");
    const ackRoute = read("src/app/api/internal/admissions-vendor-ack-worker/route.ts");
    expect(ackRoute).toContain("processVendorAcknowledgementQueue");
  });

  it("shows Received and Processed separately in Integration History and Health", () => {
    const history = read("src/components/admissions/intake-history-workspace.tsx");
    expect(history).toContain(">Processed<");
    expect(history).toContain("event.processed_at");
    expect(history).toContain('label="Received"');
    expect(history).toContain('label="Processed"');

    const health = read("src/components/admissions/integration-detail-workspace.tsx");
    expect(health).toContain(">Processed<");
    expect(health).toContain("formatDateTime(event.processed_at)");
  });

  it("keeps Received, Created, and Updated distinct on Lead Details", () => {
    const crm = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(crm).toContain('label="Received"');
    expect(crm).toContain('label="Created"');
    expect(crm).toContain('label="Updated"');
    expect(crm).toContain("lead.intake_received_at ?? lead.created_at");
    expect(crm).toContain("formatDateTime(lead.created_at, timeZone)");
    expect(crm).toContain("intakeReceivedAt: lead.intake_received_at");
    expect(crm).toContain("leadCreatedAt: lead.created_at");
  });

  it("formats Asia/Kolkata lifecycle times without forcing received == created", () => {
    const received = "2026-12-08T10:34:11.000Z"; // 16:04 IST
    const created = "2026-12-08T11:10:10.000Z"; // 16:40 IST
    expect(formatAdmissionDateTime(received, ISSM_DISPLAY_TIME_ZONE)).toBe("08/12/26, 16:04");
    expect(formatAdmissionDateTime(created, ISSM_DISPLAY_TIME_ZONE)).toBe("08/12/26, 16:40");
    expect(formatAdmissionDateTime(received)).not.toBe(formatAdmissionDateTime(created));
  });

  it("does not alter Shiksha or Website API partner routes", () => {
    const collegedunia = read(
      "src/app/api/public/admissions/partners/collegedunia/[institutionId]/route.ts",
    );
    const shiksha = read("src/app/api/public/admissions/partners/shiksha/[institutionId]/route.ts");
    const website = read("src/app/api/public/admissions/leads/[institutionId]/route.ts");
    expect(collegedunia).toContain("processCollegeduniaLeadApi");
    expect(shiksha).toContain("processShiksha");
    expect(website).toContain("processWebsiteLeadApi");
  });
});
