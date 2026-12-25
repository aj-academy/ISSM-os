import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateEmailCampaignRecipient,
  evaluateWhatsAppCampaignRecipient,
  formatRecipientExclusionReason,
  normalizeRecipientEmail,
  normalizeRecipientMobile,
  summarizeRecipientDecisions,
} from "@/lib/admissions/communications/recipient-selector-policy";
import type { EmailConsentRecord } from "@/lib/email/consent-policy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const marketingGrant: EmailConsentRecord = {
  purpose: "MARKETING",
  channel: "EMAIL",
  status: "GRANTED",
  source: "STAFF_CAPTURE",
  grantedAt: "2026-12-01T00:00:00.000Z",
  revokedAt: null,
  evidenceRef: "test",
};

describe("shared campaign recipient selector policy", () => {
  it("normalizes and rejects invalid addresses", () => {
    expect(normalizeRecipientEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(normalizeRecipientEmail("not-an-email")).toBeNull();
    expect(normalizeRecipientMobile("+91 98765 43210")).toBe("919876543210");
    expect(normalizeRecipientMobile("123")).toBeNull();
  });

  it("excludes email duplicates, invalid rows, and missing marketing consent", () => {
    const seen = new Set<string>();
    const first = evaluateEmailCampaignRecipient({
      candidate: {
        leadId: "1",
        leadNumber: "L1",
        displayName: "Ada",
        email: "ada@example.com",
        mobile: "9876543210",
        status: "NEW",
      },
      consents: [marketingGrant],
      seenAddresses: seen,
    });
    const duplicate = evaluateEmailCampaignRecipient({
      candidate: {
        leadId: "2",
        leadNumber: "L2",
        displayName: "Ada 2",
        email: "ADA@example.com",
        mobile: "9876543211",
        status: "NEW",
      },
      consents: [marketingGrant],
      seenAddresses: seen,
    });
    const noConsent = evaluateEmailCampaignRecipient({
      candidate: {
        leadId: "3",
        leadNumber: "L3",
        displayName: "No consent",
        email: "other@example.com",
        mobile: "9876543212",
        status: "NEW",
      },
      consents: [],
      seenAddresses: seen,
    });
    expect(first.eligible).toBe(true);
    expect(duplicate.reason).toBe("DUPLICATE");
    expect(noConsent.reason).toBe("NO_CONSENT");
    expect(summarizeRecipientDecisions([first, duplicate, noConsent])).toMatchObject({
      selected: 3,
      eligible: 1,
      excluded: 2,
      duplicate: 1,
      noConsent: 1,
    });
  });

  it("blocks WhatsApp opt-out and missing consent", () => {
    const seen = new Set<string>();
    const optedOut = evaluateWhatsAppCampaignRecipient({
      candidate: {
        leadId: "1",
        leadNumber: "L1",
        displayName: "Opted",
        email: null,
        mobile: "+919876543210",
        status: "NEW",
      },
      consentStatus: "OPTED_OUT",
      marketingStatus: "GRANTED",
      seenAddresses: seen,
    });
    const missing = evaluateWhatsAppCampaignRecipient({
      candidate: {
        leadId: "2",
        leadNumber: "L2",
        displayName: "Unknown",
        email: null,
        mobile: "+919876543211",
        status: "NEW",
      },
      consentStatus: "UNKNOWN",
      marketingStatus: "UNKNOWN",
      seenAddresses: seen,
    });
    const granted = evaluateWhatsAppCampaignRecipient({
      candidate: {
        leadId: "3",
        leadNumber: "L3",
        displayName: "Granted",
        email: null,
        mobile: "+919876543212",
        status: "NEW",
      },
      consentStatus: "GRANTED",
      marketingStatus: "UNKNOWN",
      seenAddresses: seen,
    });
    expect(optedOut.reason).toBe("OPTED_OUT");
    expect(missing.reason).toBe("NO_CONSENT");
    expect(granted.eligible).toBe(true);
  });

  it("shows readable exclusion labels and keeps marketing consent required", () => {
    expect(formatRecipientExclusionReason("NO_CONSENT", "EMAIL")).toBe("Email consent required");
    expect(formatRecipientExclusionReason("NO_CONSENT", "WHATSAPP")).toBe("WhatsApp consent required");
    expect(formatRecipientExclusionReason("OPTED_OUT", "EMAIL")).toBe("Opted out of email");
    const transactionalOnly = evaluateEmailCampaignRecipient({
      candidate: {
        leadId: "4",
        leadNumber: "L4",
        displayName: "Transactional only",
        email: "txn@example.com",
        mobile: "9876543213",
        status: "NEW",
      },
      consents: [{ ...marketingGrant, purpose: "TRANSACTIONAL" }],
      seenAddresses: new Set(),
    });
    expect(transactionalOnly.eligible).toBe(false);
    expect(transactionalOnly.reason).toBe("NO_CONSENT");
    const granted = evaluateEmailCampaignRecipient({
      candidate: {
        leadId: "5",
        leadNumber: "L5",
        displayName: "Granted",
        email: "ok@example.com",
        mobile: "9876543214",
        status: "NEW",
      },
      consents: [marketingGrant],
      seenAddresses: new Set(),
    });
    expect(granted.eligible).toBe(true);
  });
});

describe("shared campaign recipient selector wiring", () => {
  it("keeps filtering and snapshots on the server", () => {
    const service = read("src/server/services/admissions/communications/recipient-selector.ts");
    const api = read("src/app/api/admissions/communications/recipients/route.ts");
    const ui = read("src/components/admissions/communications/campaign-recipient-selector.tsx");
    expect(service).toContain("requireAdmissionsLeadOpsManager");
    expect(service).toContain("applyLeadReadAccess");
    expect(service).toContain("RECIPIENT_SNAPSHOT_BATCH_SIZE");
    expect(service).toContain("revalidateCampaignRecipientSnapshot");
    expect(api).toContain("listCampaignRecipientPage");
    expect(ui).toContain("/api/admissions/communications/recipients");
    expect(ui).toContain("Select all matching");
    expect(ui).toContain("AbortController");
    expect(ui).toContain("formatRecipientExclusionReason");
    expect(ui).toContain("recordEmailConsent");
    expect(ui).not.toContain("NO_CONSENT");
    expect(ui).not.toContain("xlsx");
    expect(service).toContain("recordSelectedEmailMarketingConsent");
    expect(service).toContain("STAFF_CAPTURE");
    expect(api).toContain("recordEmailConsent");
  });

  it("adds the snapshot tables without rewriting existing communication data", () => {
    const sql = read("supabase/migrations/20261225120000_admissions_communication_recipient_snapshots.sql");
    expect(sql).toContain("admission_communication_recipient_snapshots");
    expect(sql).toContain("is_admissions_lead_ops_manager");
    expect(sql).toContain("enable row level security");
    expect(sql).not.toContain("drop table");
    expect(sql).not.toContain("delete from");
  });
});
