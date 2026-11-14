import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatWhatsAppRecipientDisplay,
  normalizeWhatsAppDigits,
  whatsappHref,
} from "@/lib/admissions/lead-contact-hrefs";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("lead profile call outcome and follow-up sync", () => {
  it("defaults Indian mobiles to +91 without duplicating country code", () => {
    expect(normalizeWhatsAppDigits("9876543210")).toBe("919876543210");
    expect(normalizeWhatsAppDigits("+91 98765 43210")).toBe("919876543210");
    expect(normalizeWhatsAppDigits("0919876543210")).toBe("919876543210");
    expect(normalizeWhatsAppDigits("+1 415 555 2671")).toBe("14155552671");
    expect(whatsappHref("9876543210", "Hi")).toBe("https://wa.me/919876543210?text=Hi");
    expect(formatWhatsAppRecipientDisplay("9876543210")).toBe("+919876543210");
  });

  it("syncs lead.next_follow_up_at from scheduled follow-ups", () => {
    const followups = read("src/server/services/admissions/lead-followups.ts");
    expect(followups).toContain("syncLeadNextFollowUpAt");
    expect(followups).toContain("next_follow_up_at");
    expect(followups).toMatch(/createScheduledFollowup[\s\S]*syncLeadNextFollowUpAt/);
    expect(followups).toMatch(/completeFollowup[\s\S]*syncLeadNextFollowUpAt/);
    expect(followups).toMatch(/rescheduleFollowup[\s\S]*syncLeadNextFollowUpAt/);
    expect(followups).toMatch(/cancelFollowup[\s\S]*syncLeadNextFollowUpAt/);
  });

  it("records call outcome with remarks and optional next follow-up", () => {
    const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(workspace).toContain("Record Call Outcome");
    expect(workspace).toContain("mapCallOutcomeFormValue");
    expect(workspace).toContain("WRONG_NUMBER");
    expect(workspace).toContain("createFollowupAfterCall");
    expect(workspace).toContain("followupDueAt");
    expect(workspace).toContain('name="remarks"');
    expect(workspace).toContain("logCallAction");
  });

  it("compacts source intelligence and admission journey into popups", () => {
    const source = read("src/components/admissions/source-intelligence-card.tsx");
    const journey = read("src/components/admissions/lead-admission-journey-preview.tsx");
    expect(source).toContain("View Details");
    expect(source).toContain("AdmissionsModal");
    expect(source).not.toContain("First acquisition, latest touch, closing source");
    expect(journey).toContain("View Journey");
    expect(journey).toContain("Current Stage");
    expect(journey).not.toContain("Contextual overview of this enquiry");
  });

  it("keeps mobile sticky Call/WhatsApp/Email and More sheet", () => {
    const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(workspace).toContain("issm-adm-lead-sticky-actions");
    expect(workspace).toContain('title="Lead actions"');
    expect(workspace).toContain("overflow-x-hidden");
    expect(workspace).toContain("[overflow-wrap:anywhere]");
    expect(workspace).toContain('setModal({ kind: "call" })');
  });

  it("stacks Contact/Lead-details InfoRow label above value on mobile", () => {
    const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(workspace).toContain("function InfoRow");
    expect(workspace).toContain("flex-col items-stretch");
    expect(workspace).toContain("sm:flex-row");
    expect(workspace).toContain("flex-1");
    expect(workspace).toContain("text-left");
    expect(workspace).toContain("sm:text-right");
    expect(workspace).toContain('overflowWrap: "anywhere"');
    expect(workspace).not.toMatch(
      /function InfoRow\([\s\S]*?flex items-start justify-between gap-3 py-1\.5/,
    );
  });
});
