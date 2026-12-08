import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildVendorAcknowledgementEmail,
  buildVendorMachineAcknowledgement,
  DEFAULT_VENDOR_ACK_SETTINGS,
  isVendorAckEligibleProvider,
  parseVendorAckSettings,
  safeVendorRejectionReason,
  shouldQueueIndividualVendorEmail,
  shouldSendBatchSummaryEmail,
} from "@/lib/admissions/vendor-acknowledgement";
import {
  normalizeShikshaFixturePayload,
  DEFAULT_SHIKSHA_MAPPINGS,
} from "@/lib/admissions/shiksha-normalize";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("vendor acknowledgement policy", () => {
  it("queues NEW_LEAD_CREATED / MATCHED_EXISTING / NEEDS_REVIEW / REJECTED when configured", () => {
    const base = {
      ...DEFAULT_VENDOR_ACK_SETTINGS,
      enabled: true,
      individualEmail: true,
      notifyNewLead: true,
      notifyMatched: true,
      notifyReview: true,
      notifyRejected: true,
    };
    expect(shouldQueueIndividualVendorEmail({ ...base, result: "CREATED" })).toBe(true);
    expect(shouldQueueIndividualVendorEmail({ ...base, result: "DUPLICATE" })).toBe(true);
    expect(shouldQueueIndividualVendorEmail({ ...base, result: "AMBIGUOUS_DUPLICATE" })).toBe(true);
    expect(shouldQueueIndividualVendorEmail({ ...base, result: "INVALID" })).toBe(true);
  });

  it("does not queue when acknowledgement disabled", () => {
    expect(
      shouldQueueIndividualVendorEmail({
        ...DEFAULT_VENDOR_ACK_SETTINGS,
        enabled: false,
        individualEmail: true,
        result: "CREATED",
      }),
    ).toBe(false);
  });

  it("batch members never get individual emails; batch summary stays on", () => {
    expect(
      shouldQueueIndividualVendorEmail({
        ...DEFAULT_VENDOR_ACK_SETTINGS,
        enabled: true,
        individualEmail: true,
        result: "CREATED",
        isBatchMember: true,
      }),
    ).toBe(false);
    expect(
      shouldSendBatchSummaryEmail({
        enabled: true,
        batchSummary: true,
      }),
    ).toBe(true);
  });

  it("builds privacy-safe emails without counsellor / other vendors / lead ids", () => {
    const matched = buildVendorAcknowledgementEmail({
      vendorName: "Shiksha",
      receiptCode: "VR-2026-0001844",
      receivedAt: "2026-10-07T10:00:00.000Z",
      programmeLabel: "MBA",
      result: "DUPLICATE",
      institutionName: "Demo College",
    });
    expect(matched.subject).toContain("VR-2026-0001844");
    expect(matched.text).toContain(
      "The enquiry matched an existing institution record and your attribution has been recorded",
    );
    expect(matched.text).toContain("Demo College Admissions");
    expect(matched.text).not.toMatch(
      /counsellor|Meta|lead_id|journey|duplicate candidate|primary source|interview|offer status|admission status/i,
    );

    const created = buildVendorMachineAcknowledgement({
      receiptCode: "VR-2026-0001843",
      intakeEventId: "evt",
      result: "CREATED",
    });
    expect(created.status).toBe("NEW_LEAD_CREATED");
    expect(created.success).toBe(true);
  });

  it("exposes only safe rejection reasons", () => {
    expect(safeVendorRejectionReason("INVALID_MOBILE")).toBe("Mobile number is invalid.");
    expect(safeVendorRejectionReason("INTERNAL_LOCK_TIMEOUT")).toBe(
      "Required information was invalid.",
    );
  });

  it("parses acknowledgement config including recipient_email alias", () => {
    const parsed = parseVendorAckSettings({
      acknowledgement: {
        enabled: true,
        recipient_email: "vendor@example.com",
        notify_review: false,
        individual_email: true,
      },
    });
    expect(parsed.enabled).toBe(true);
    expect(parsed.toEmails).toEqual(["vendor@example.com"]);
    expect(parsed.notifyReview).toBe(false);
    expect(parsed.individualEmail).toBe(true);
  });

  it("marks portal providers as ack-eligible", () => {
    expect(isVendorAckEligibleProvider("SHIKSHA")).toBe(true);
    expect(isVendorAckEligibleProvider("META_LEAD_ADS")).toBe(false);
  });
});

describe("vendor acknowledgement wiring", () => {
  it("queues ack after intake finalization without rolling back leads", () => {
    const intake = read("src/server/services/admissions/lead-intake.ts");
    const ack = read("src/server/services/admissions/vendor-acknowledgements.ts");
    const intakeWorker = read("src/app/api/internal/admissions-intake-worker/route.ts");
    const ackWorker = read("src/app/api/internal/admissions-vendor-ack-worker/route.ts");
    expect(intake).toContain("maybeQueueVendorAckAfterIntake");
    expect(intake).toContain("Vendor acknowledgement queue skipped after intake");
    expect(ack).toContain("queueVendorAcknowledgementSafe");
    expect(ack).toContain("queueBatchAcknowledgementSafe");
    expect(ack).toContain("retryVendorAcknowledgement");
    expect(ack).toContain("ignoreDuplicates: true");
    expect(ack).toContain("admissions_claim_vendor_acknowledgements");
    expect(ack).toContain("processVendorAcknowledgementQueue");
    expect(intakeWorker).not.toContain("processVendorAcknowledgementQueue");
    expect(ackWorker).toContain("processVendorAcknowledgementQueue");
    expect(ackWorker).toContain("isCronAuthorized");
    expect(ack).not.toContain("throw new Error"); // soft-fail helpers
  });

  it("migration hardens ack retry + receipt uniqueness + claim RPC", () => {
    const base = read(
      "supabase/migrations/20261007120000_admissions_integration_hub_vendor_receipts.sql",
    );
    const harden = read(
      "supabase/migrations/20261007200000_admissions_vendor_ack_hardening.sql",
    );
    const claim = read(
      "supabase/migrations/20261007210000_admissions_vendor_ack_claim_rpc.sql",
    );
    expect(base).toContain("admissions_next_vendor_receipt_code");
    expect(base).toContain("VR-%s-%s");
    expect(base).toContain("primary key (institution_id, year_label)");
    expect(base).toContain("admission_integration_intake_events_receipt_code_uidx");
    expect(harden).toContain("PROCESSING");
    expect(harden).toContain("next_attempt_at");
    expect(harden).toContain("admission_vendor_acknowledgements_event_email_uidx");
    expect(harden).not.toMatch(/drop table/i);
    expect(claim).toContain("for update skip locked");
    expect(claim).toContain("admissions_claim_vendor_acknowledgements");
    expect(claim).not.toMatch(/drop table/i);
  });
});

describe("Shiksha adapter", () => {
  it("normalizes mock fixtures through field mappings", () => {
    const { normalized, error } = normalizeShikshaFixturePayload(
      {
        external_lead_id: "SK-1001",
        candidate_name: "Arjun Kumar",
        mobile: "9876543210",
        email: "arjun@example.com",
        course_name: "MBA Business Analytics",
        city: "Chennai",
        campaign: "MBA 2026",
      },
      DEFAULT_SHIKSHA_MAPPINGS,
    );
    expect(error).toBeUndefined();
    expect(normalized?.externalLeadId).toBe("SK-1001");
    expect(normalized?.firstName).toBe("Arjun");
    expect(normalized?.lastName).toBe("Kumar");
    expect(normalized?.mobile).toBe("9876543210");
    expect(normalized?.courseRaw).toBe("MBA Business Analytics");
    // Unmapped course stays programme-neutral (shared intake rule).
    expect(normalized?.programmeCode).toBeNull();
    expect(normalized?.campaign).toBe("MBA 2026");
    expect(normalized?.originalPayload?.external_lead_id).toBe("SK-1001");
  });

  it("rejects missing external lead id (not mobile-only idempotency)", () => {
    const { normalized, error } = normalizeShikshaFixturePayload(
      { candidate_name: "Arjun", mobile: "9876543210" },
      DEFAULT_SHIKSHA_MAPPINGS,
    );
    expect(normalized).toBeNull();
    expect(error).toBe("MISSING_EXTERNAL_LEAD_ID");
  });

  it("routes through processAdmissionLeadIntake and keeps legacy webhook at 501", () => {
    const adapter = read("src/server/services/admissions/providers/shiksha.ts");
    expect(adapter).toContain("processAdmissionLeadIntake");
    expect(adapter).toContain("processShikshaLeadApi");
    expect(adapter).toContain("SHIKSHA");
    expect(adapter).toContain("shiksha:${input.integrationId}:${input.lead.externalLeadId}");
    expect(adapter).toContain("processShikshaWebhook");
    expect(adapter).toContain("501");
    expect(adapter).toContain("PROPOSED_CONTRACT_PENDING_CONFIRMATION");
    expect(adapter).not.toMatch(/https?:\/\/api\.shiksha/i);
    expect(adapter).toContain("normalizeShikshaFixturePayload");
    expect(read("src/lib/admissions/shiksha-normalize.ts")).toContain("originalPayload");
  });

  it("documents proposed partner API and wires Hub key generation", () => {
    const docs = read("docs/admissions-shiksha-adapter.md");
    const apiDoc = read("docs/admissions-shiksha-lead-api.md");
    const detail = read("src/components/admissions/integration-detail-workspace.tsx");
    const actions = read("src/server/actions/admissions-integrations.ts");
    expect(docs).toContain("BLOCKED");
    expect(docs).toContain("external_lead_id");
    expect(apiDoc).toContain("PROPOSED");
    expect(apiDoc).toContain("/api/public/admissions/partners/shiksha/");
    expect(detail.toLowerCase()).toContain("proposed");
    expect(actions).toContain("generateShikshaApiKeyAction");
    expect(actions).toContain("createPortalConnectionAction");
    expect(actions).toContain("processShikshaTestLeadAction");
    expect(actions).toContain("retryVendorAcknowledgementAction");
  });
});
