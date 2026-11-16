import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  computeServiceWindowExpiresAt,
  conversationStatusForMatch,
  extractWhatsAppWebhookEntities,
  isMeaningfulInboundReply,
  isWhatsAppOptOutText,
  resolveWhatsAppLeadMatch,
  shouldApplyWhatsAppDeliveryStatus,
  whatsappWebhookEventKey,
} from "@/lib/admissions/communications/whatsapp-inbound-policy";

const root = resolve(process.cwd());
const w3MigrationName =
  "20261111160100_admissions_whatsapp_inbound_conversations.sql";
const migration = readFileSync(
  resolve(root, "supabase/migrations", w3MigrationName),
  "utf8",
);

describe("WhatsApp inbound policy (W3)", () => {
  it("detects STOP/UNSUBSCRIBE opt-out keywords without restoring consent on other text", () => {
    expect(isWhatsAppOptOutText("STOP")).toBe(true);
    expect(isWhatsAppOptOutText(" unsubscribe ")).toBe(true);
    expect(isWhatsAppOptOutText("OPT-OUT")).toBe(true);
    expect(isWhatsAppOptOutText("Hello, still interested")).toBe(false);
    expect(isMeaningfulInboundReply({ messageType: "TEXT", bodyText: "STOP" })).toBe(false);
    expect(isMeaningfulInboundReply({ messageType: "TEXT", bodyText: "Thanks" })).toBe(true);
  });

  it("opens a 24h CS window from inbound time only", () => {
    const inbound = new Date("2026-11-11T10:00:00.000Z");
    const expires = computeServiceWindowExpiresAt(inbound);
    expect(expires.toISOString()).toBe("2026-11-12T10:00:00.000Z");
  });

  it("does not guess when multiple leads share a mobile", () => {
    expect(resolveWhatsAppLeadMatch([])).toEqual({ kind: "UNMATCHED" });
    expect(
      resolveWhatsAppLeadMatch([
        { id: "a", assigned_to_user_id: "u1" },
        { id: "b", assigned_to_user_id: null },
      ]),
    ).toEqual({ kind: "AMBIGUOUS", leadIds: ["a", "b"] });
    expect(conversationStatusForMatch({ kind: "AMBIGUOUS", leadIds: ["a", "b"] }, false)).toBe(
      "AMBIGUOUS",
    );
    expect(
      conversationStatusForMatch(
        { kind: "MATCHED", leadId: "a", assignedCounsellorUserId: "u1" },
        true,
      ),
    ).toBe("OPTED_OUT");
  });

  it("protects delivery status from out-of-order downgrades", () => {
    expect(shouldApplyWhatsAppDeliveryStatus({ current: "READ", next: "DELIVERED" })).toBe(false);
    expect(shouldApplyWhatsAppDeliveryStatus({ current: "DELIVERED", next: "READ" })).toBe(true);
    expect(shouldApplyWhatsAppDeliveryStatus({ current: "FAILED", next: "DELIVERED" })).toBe(false);
    expect(shouldApplyWhatsAppDeliveryStatus({ current: "SENT", next: "DELIVERED" })).toBe(true);
  });

  it("extracts multi-message + status payloads including button/list replies", () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "PN-1" },
                contacts: [{ wa_id: "919876543210" }],
                messages: [
                  {
                    id: "wamid.in.1",
                    from: "919876543210",
                    timestamp: "1731312000",
                    type: "text",
                    text: { body: "Hello" },
                  },
                  {
                    id: "wamid.in.2",
                    from: "919876543210",
                    timestamp: "1731312001",
                    type: "interactive",
                    interactive: {
                      type: "button_reply",
                      button_reply: { id: "yes", title: "Yes" },
                    },
                  },
                  {
                    id: "wamid.in.3",
                    from: "919876543210",
                    timestamp: "1731312002",
                    type: "interactive",
                    interactive: {
                      type: "list_reply",
                      list_reply: { id: "opt1", title: "Option 1" },
                    },
                  },
                  {
                    id: "wamid.in.4",
                    from: "919876543210",
                    timestamp: "1731312003",
                    type: "image",
                    image: { id: "media-1", mime_type: "image/jpeg", sha256: "abc" },
                  },
                ],
                statuses: [
                  { id: "wamid.out.1", status: "delivered", timestamp: "1731312010" },
                  { id: "wamid.out.1", status: "read", timestamp: "1731312020" },
                ],
              },
            },
          ],
        },
      ],
    };
    const { inbound, statuses } = extractWhatsAppWebhookEntities(payload);
    expect(inbound).toHaveLength(4);
    expect(inbound[0]).toMatchObject({
      providerMessageId: "wamid.in.1",
      messageType: "TEXT",
      bodyText: "Hello",
      mobileE164: "919876543210",
    });
    expect(inbound[1]?.messageType).toBe("BUTTON");
    expect(inbound[2]?.messageType).toBe("LIST");
    expect(inbound[3]).toMatchObject({
      messageType: "IMAGE",
      mediaId: "media-1",
      mediaMimeType: "image/jpeg",
    });
    expect(statuses).toHaveLength(2);
    expect(statuses[0]?.status).toBe("delivered");
    expect(statuses[1]?.status).toBe("read");
  });

  it("builds stable webhook event keys from payload hashes", () => {
    const a = whatsappWebhookEventKey("inst", "abc");
    const b = whatsappWebhookEventKey("inst", "abc");
    const c = whatsappWebhookEventKey("inst", "xyz");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toHaveLength(64);
  });
});

describe("WhatsApp inbound migration contract", () => {
  it("uses a collision-free version that does not reuse main HR 20261111160000", () => {
    expect(w3MigrationName.startsWith("20261111160100_")).toBe(true);
    expect(
      existsSync(
        resolve(
          root,
          "supabase/migrations/20261111160000_admissions_whatsapp_inbound_conversations.sql",
        ),
      ),
    ).toBe(false);
    const versions = readdirSync(resolve(root, "supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.filter((version) => version === "20261111160100")).toHaveLength(1);
  });

  it("creates conversations/messages/webhook ledger with RLS and no authenticated deletes", () => {
    expect(migration).toContain("create table if not exists public.admission_whatsapp_conversations");
    expect(migration).toContain("create table if not exists public.admission_whatsapp_messages");
    expect(migration).toContain("create table if not exists public.admission_whatsapp_webhook_events");
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("admissions_cancel_whatsapp_no_response_jobs");
    expect(migration).toContain("WHATSAPP_INBOUND_RECEIVED");
    expect(migration).not.toMatch(/\bdrop table\b/i);
    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).toContain("grant select on table public.admission_whatsapp_messages to authenticated");
    expect(migration).not.toContain(
      "grant delete on table public.admission_whatsapp_messages to authenticated",
    );
  });
});
