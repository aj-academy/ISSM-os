/**
 * Rehearsal-only mock E2E: validates five-PR coexistence at the pure-policy layer.
 * No network, no DB, no live providers. Disposable worktree only — not for source PRs.
 */
import { describe, expect, it } from "vitest";
import { applyFieldMappings } from "@/lib/admissions/lead-intake-helpers";
import {
  DEFAULT_WEBSITE_LEAD_MAPPINGS,
  extractWebsiteLeadAttribution,
  sanitizeWebsiteLeadPayload,
} from "@/lib/admissions/website-lead-contract";
import { websiteLeadNotificationsAreGated } from "@/lib/admissions/website-lead-communication-boundary";
import { extractMetaLeadgenReferences } from "@/lib/admissions/meta-lead-payload";
import { parseGoogleAdsLeadPayload } from "@/lib/admissions/google-ads-payload";
import { evaluateWhatsAppSendGate } from "@/lib/admissions/communications/whatsapp-security";
import { isEmailInboundEnabled } from "@/lib/email/inbound-feature";
import { decideInboundAssociation } from "@/lib/email/inbound-association";

describe("rehearsal mock E2E: five-PR coexistence (pure)", () => {
  it("1 website form -> sanitized CRM lead mapping (no privileged spoof)", () => {
    const clean = sanitizeWebsiteLeadPayload({
      "name-1": "Synthetic Website Student",
      "email-1": "website.synth@example.test",
      "phone-1": "9876543210",
      "select-1": "MBA",
      institution_id: "spoof-inst",
      source: "META_LEAD_ADS",
      api_key: "should-not-travel",
    });
    expect(clean.institution_id).toBeUndefined();
    expect(clean.source).toBeUndefined();
    expect(clean.api_key).toBeUndefined();
    const mapped = applyFieldMappings(clean as Record<string, string>, [...DEFAULT_WEBSITE_LEAD_MAPPINGS]);
    expect(mapped).toMatchObject({
      email: "website.synth@example.test",
      mobile: "9876543210",
      programmeCode: "MBA",
    });
    expect(websiteLeadNotificationsAreGated()).toBe(true);
  });

  it("2 Meta Lead Ads -> attribution refs including campaign/adset", () => {
    const meta = extractMetaLeadgenReferences({
      entry: [
        {
          changes: [
            {
              field: "leadgen",
              value: {
                leadgen_id: "M1",
                page_id: "P",
                form_id: "F",
                ad_id: "A",
                adset_id: "S",
                campaign_id: "C",
                created_time: 9,
              },
            },
          ],
        },
      ],
    });
    expect(meta[0]).toMatchObject({
      leadgenId: "M1",
      adId: "A",
      adsetId: "S",
      campaignId: "C",
    });
  });

  it("3 Google Lead Forms -> attribution without treating google_key as lead id", () => {
    const google = parseGoogleAdsLeadPayload({
      lead_id: "G1",
      user_column_data: [
        { column_name: "Full Name", string_value: "Synthetic Google Student" },
        { column_name: "Email", string_value: "google.synth@example.test" },
        { column_name: "User Phone", string_value: "9876543210" },
      ],
      campaign_id: "20000000000",
      form_id: "40000000000",
      google_key: "test-key-not-real",
      is_test: true,
    });
    expect(google.ok).toBe(true);
    if (google.ok) {
      expect(google.leadId).toBe("G1");
      expect(google.campaignId).toBe("20000000000");
      expect(google.mapped.email).toBe("google.synth@example.test");
      expect(JSON.stringify(google.mapped)).not.toContain("test-key-not-real");
    }
  });

  it("4 lead-created email path stays feature-gated (inbound off by default)", () => {
    expect(isEmailInboundEnabled(undefined)).toBe(false);
    expect(isEmailInboundEnabled("")).toBe(false);
    expect(isEmailInboundEnabled("false")).toBe(false);
  });

  it("5 WhatsApp live-off fails closed even with consent (no provider dispatch)", () => {
    const blocked = evaluateWhatsAppSendGate({
      channelEnabled: true,
      liveEnabled: false,
      consentStatus: "GRANTED",
      hasAccessToken: true,
      hasPhoneNumberId: true,
    });
    expect(blocked).toMatchObject({ allowed: false, reason: "LIVE_KILL_SWITCH" });
  });

  it("6 WhatsApp missing credentials fails closed safely", () => {
    const blocked = evaluateWhatsAppSendGate({
      channelEnabled: true,
      liveEnabled: true,
      consentStatus: "GRANTED",
      hasAccessToken: false,
      hasPhoneNumberId: false,
    });
    expect(blocked).toMatchObject({ allowed: false, reason: "CONFIG_ERROR" });
  });

  it("7 inbound WhatsApp/email association quarantines cross-institution candidates", () => {
    const decision = decideInboundAssociation({
      identity: {
        providerMessageId: "msg-1",
        fromEmail: "student@example.test",
        toEmail: "inbox@example.test",
        subject: "Re: hello",
        inReplyTo: null,
        references: [],
        hasAttachments: false,
        attachmentCount: 0,
        attachmentBytesTotal: 0,
      },
      candidates: [
        {
          institutionId: "inst-a",
          recordType: "LEAD",
          recordId: "L1",
          matchReason: "EXACT_FROM_EMAIL",
        },
        {
          institutionId: "inst-b",
          recordType: "LEAD",
          recordId: "L2",
          matchReason: "EXACT_FROM_EMAIL",
        },
      ],
    });
    expect(decision).toEqual({
      outcome: "QUARANTINED",
      reason: "CROSS_INSTITUTION_CONFLICT",
      candidateCount: 2,
    });
  });

  it("8 duplicate inbound provider ids are rejected (idempotency)", () => {
    const decision = decideInboundAssociation({
      identity: {
        providerMessageId: "msg-dup",
        fromEmail: "student@example.test",
        toEmail: "inbox@example.test",
        subject: "hello",
        inReplyTo: null,
        references: [],
        hasAttachments: false,
        attachmentCount: 0,
        attachmentBytesTotal: 0,
      },
      candidates: [
        {
          institutionId: "inst-a",
          recordType: "LEAD",
          recordId: "L1",
          matchReason: "EXACT_FROM_EMAIL",
        },
      ],
      alreadyProcessedProviderIds: new Set(["msg-dup"]),
    });
    expect(decision).toEqual({ outcome: "DUPLICATE", providerMessageId: "msg-dup" });
  });

  it("9 website attribution capture remains consent-aware", () => {
    const granted = extractWebsiteLeadAttribution({
      form_id: "2313",
      utm_source: "google",
      consent_given: true,
    });
    expect(granted.consentState).toBe("granted");
  });

  it("10 all live-off / missing-credential paths refuse dispatch", () => {
    expect(
      evaluateWhatsAppSendGate({
        channelEnabled: false,
        liveEnabled: true,
        consentStatus: "GRANTED",
        hasAccessToken: true,
        hasPhoneNumberId: true,
      }).allowed,
    ).toBe(false);
    expect(isEmailInboundEnabled("true")).toBe(true);
  });
});
