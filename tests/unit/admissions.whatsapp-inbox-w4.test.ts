import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  canCounsellorReplyToConversation,
  canLinkWhatsAppLead,
  canManageWhatsAppAssignment,
  isWhatsAppInboxScope,
  isWhatsAppSessionWindowOpen,
  previewWhatsAppBody,
  sanitizeSessionText,
} from "@/lib/admissions/communications/whatsapp-inbox-policy";

const root = resolve(process.cwd());
const migration = readFileSync(
  resolve(root, "supabase/migrations/20261111170000_admissions_whatsapp_inbox_foundation.sql"),
  "utf8",
);

describe("WhatsApp inbox policy (W4)", () => {
  it("scopes and CS window helpers behave fail-closed", () => {
    expect(isWhatsAppInboxScope("MY")).toBe(true);
    expect(isWhatsAppInboxScope("TEAM")).toBe(false);
    expect(isWhatsAppSessionWindowOpen(null)).toBe(false);
    expect(
      isWhatsAppSessionWindowOpen(new Date(Date.now() + 60_000).toISOString()),
    ).toBe(true);
    expect(
      isWhatsAppSessionWindowOpen(new Date(Date.now() - 60_000).toISOString()),
    ).toBe(false);
  });

  it("enforces counsellor reply and assignment gates", () => {
    expect(
      canCounsellorReplyToConversation({
        canManageLeadOps: false,
        canManageLeads: true,
        actorUserId: "c1",
        assignedCounsellorUserId: "c1",
        status: "OPEN",
      }),
    ).toBe(true);
    expect(
      canCounsellorReplyToConversation({
        canManageLeadOps: false,
        canManageLeads: true,
        actorUserId: "c1",
        assignedCounsellorUserId: "c2",
        status: "OPEN",
      }),
    ).toBe(false);
    expect(
      canCounsellorReplyToConversation({
        canManageLeadOps: false,
        canManageLeads: true,
        actorUserId: "c1",
        assignedCounsellorUserId: "c1",
        status: "OPTED_OUT",
      }),
    ).toBe(false);
    expect(canManageWhatsAppAssignment({ canManageLeadOps: true })).toBe(true);
    expect(canManageWhatsAppAssignment({ canManageLeadOps: false })).toBe(false);
    expect(canLinkWhatsAppLead({ canManageLeadOps: true, status: "AMBIGUOUS" })).toBe(true);
    expect(canLinkWhatsAppLead({ canManageLeadOps: false, status: "UNMATCHED" })).toBe(false);
  });

  it("sanitizes session text and builds previews safely", () => {
    expect(sanitizeSessionText("")).toBeNull();
    expect(sanitizeSessionText("x".repeat(4097))).toBeNull();
    expect(sanitizeSessionText(" Hello ")).toBe("Hello");
    expect(previewWhatsAppBody({ bodyText: "Thanks" })).toBe("Thanks");
    expect(previewWhatsAppBody({ messageType: "IMAGE" })).toBe("[Image]");
  });

  it("migration stays additive with RLS and no live enablement", () => {
    expect(migration).toMatch(/admission_whatsapp_assignment_events/);
    expect(migration).toMatch(/staff_last_read_at/);
    expect(migration).toMatch(/unread_inbound_count/);
    expect(migration).toMatch(/sent_by_user_id/);
    expect(migration).toMatch(/enable row level security/);
    expect(migration).toMatch(/force row level security/);
    expect(migration).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(migration).not.toMatch(/\bTRUNCATE\b/i);
    expect(migration).not.toMatch(/live_enabled\s*=\s*true/i);
    expect(migration).toMatch(/template_id drop not null/i);
  });
});
