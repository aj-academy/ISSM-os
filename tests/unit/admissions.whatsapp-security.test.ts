import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  WHATSAPP_GRAPH_API_VERSION_DEFAULT,
  WHATSAPP_GRAPH_API_VERSION_LEGACY,
  buildWhatsAppMessagesUrl,
  evaluateWhatsAppSendGate,
  parseWhatsAppChannelSecurityConfig,
  shouldCancelPendingWhatsAppJobs,
} from "@/lib/admissions/communications/whatsapp-security";

const root = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("WhatsApp security policy (W1)", () => {
  it("defaults live_enabled to false (fail closed)", () => {
    const config = parseWhatsAppChannelSecurityConfig({ phone_number_id: "PN-1" });
    expect(config.liveEnabled).toBe(false);
    expect(config.phoneNumberId).toBe("PN-1");
    expect(config.wabaId).toBeNull();
    expect(config.graphApiVersion).toBe(WHATSAPP_GRAPH_API_VERSION_DEFAULT);
    expect(config.rateLimitPerHour).toBeGreaterThan(0);
  });

  it("parses WABA ID, live flag, and Graph version without accepting secret keys as config", () => {
    const config = parseWhatsAppChannelSecurityConfig({
      phone_number_id: " PN-9 ",
      waba_id: " WABA-1 ",
      live_enabled: "true",
      graph_api_version: "26.0",
    });
    expect(config.phoneNumberId).toBe("PN-9");
    expect(config.wabaId).toBe("WABA-1");
    expect(config.liveEnabled).toBe(true);
    expect(config.graphApiVersion).toBe("v26.0");
  });

  it("builds Graph messages URL with pinned version (not legacy v19)", () => {
    const url = buildWhatsAppMessagesUrl("PN-1", WHATSAPP_GRAPH_API_VERSION_DEFAULT);
    expect(url).toBe("https://graph.facebook.com/v26.0/PN-1/messages");
    expect(url).not.toContain(WHATSAPP_GRAPH_API_VERSION_LEGACY);
  });

  it("refuses sends when channel disabled, kill switch off, or consent missing/opted out", () => {
    const base = {
      channelEnabled: true,
      liveEnabled: true,
      consentStatus: "GRANTED" as const,
      hasAccessToken: true,
      hasPhoneNumberId: true,
    };
    expect(evaluateWhatsAppSendGate(base).allowed).toBe(true);

    expect(evaluateWhatsAppSendGate({ ...base, channelEnabled: false })).toMatchObject({
      allowed: false,
      reason: "CHANNEL_DISABLED",
      retryable: false,
    });
    expect(evaluateWhatsAppSendGate({ ...base, liveEnabled: false })).toMatchObject({
      allowed: false,
      reason: "LIVE_KILL_SWITCH",
    });
    expect(evaluateWhatsAppSendGate({ ...base, consentStatus: null })).toMatchObject({
      allowed: false,
      reason: "CONSENT_REQUIRED",
    });
    expect(evaluateWhatsAppSendGate({ ...base, consentStatus: "UNKNOWN" })).toMatchObject({
      allowed: false,
      reason: "CONSENT_REQUIRED",
    });
    expect(evaluateWhatsAppSendGate({ ...base, consentStatus: "DENIED" })).toMatchObject({
      allowed: false,
      reason: "CONSENT_DENIED",
    });
    expect(evaluateWhatsAppSendGate({ ...base, consentStatus: "OPTED_OUT" })).toMatchObject({
      allowed: false,
      reason: "OPTED_OUT",
    });
    expect(evaluateWhatsAppSendGate({ ...base, hasAccessToken: false })).toMatchObject({
      allowed: false,
      reason: "CONFIG_ERROR",
    });
  });

  it("cancels pending jobs only when messaging transitions from sendable to blocked", () => {
    expect(
      shouldCancelPendingWhatsAppJobs({
        previousEnabled: true,
        previousLiveEnabled: true,
        nextEnabled: false,
        nextLiveEnabled: true,
      }),
    ).toBe(true);
    expect(
      shouldCancelPendingWhatsAppJobs({
        previousEnabled: true,
        previousLiveEnabled: true,
        nextEnabled: true,
        nextLiveEnabled: false,
      }),
    ).toBe(true);
    expect(
      shouldCancelPendingWhatsAppJobs({
        previousEnabled: false,
        previousLiveEnabled: false,
        nextEnabled: false,
        nextLiveEnabled: false,
      }),
    ).toBe(false);
    expect(
      shouldCancelPendingWhatsAppJobs({
        previousEnabled: true,
        previousLiveEnabled: true,
        nextEnabled: true,
        nextLiveEnabled: true,
      }),
    ).toBe(false);
  });

  it("treats security gate categories as permanent communication failures", async () => {
    const { isPermanentCommunicationFailure, isRetryableCommunicationFailure } = await import(
      "@/lib/admissions/domain-event-policy"
    );
    for (const category of [
      "CHANNEL_DISABLED",
      "LIVE_KILL_SWITCH",
      "CONSENT_REQUIRED",
      "CONSENT_DENIED",
      "OPTED_OUT",
    ]) {
      expect(isPermanentCommunicationFailure(category)).toBe(true);
      expect(isRetryableCommunicationFailure(category)).toBe(false);
    }
  });

  it("ships additive consent migration with RLS and cancel RPC (no historical rewrite)", () => {
    const migration = read(
      "supabase/migrations/20261111140000_admissions_whatsapp_security_foundation.sql",
    );
    expect(migration).toContain("admission_whatsapp_consent");
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("admissions_cancel_pending_whatsapp_jobs");
    expect(migration).toContain("grant execute on function public.admissions_cancel_pending_whatsapp_jobs");
    expect(migration).toContain("grant select, insert, update on table public.admission_whatsapp_consent to service_role");
    expect(migration).toContain("to service_role");
    expect(migration).not.toMatch(/drop table if exists public\.admission_communication_jobs/i);
    expect(migration).not.toMatch(/grant .+ on table public\.admission_whatsapp_consent to anon/i);
  });

  it("ships additive service_role channel/secret grants without opening secrets to staff JWT", () => {
    const migration = read(
      "supabase/migrations/20261111150000_admissions_communication_channel_service_grants.sql",
    );
    expect(migration).toContain("grant select on table public.admission_communication_channels to service_role");
    expect(migration).toContain(
      "grant select, insert, update on table public.admission_communication_channel_secrets",
    );
    expect(migration).toContain("to service_role");
    expect(migration).not.toMatch(/\bgrant\b[\s\S]*?\bto\s+anon\b/i);
    expect(migration).not.toMatch(/\bgrant\b[\s\S]*?\bto\s+authenticated\b/i);
    expect(migration).not.toMatch(/disable row level security/i);
    expect(migration).not.toMatch(/drop policy/i);
  });

  it("wires adapter and worker gates without placeholder Meta success", () => {
    const adapter = read("src/server/services/admissions/communications/whatsapp.ts");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    const channels = read("src/server/services/admissions/communications/channels.ts");
    expect(adapter).toContain("evaluateWhatsAppSendGate");
    expect(adapter).toContain("buildWhatsAppMessagesUrl");
    expect(adapter).toContain("parseWhatsAppChannelSecurityConfig");
    expect(adapter).not.toMatch(/v19\.0/);
    expect(adapter).toContain("leadId");
    expect(worker).toContain("leadId: job.lead_id");
    expect(channels).toContain("cancelPendingWhatsAppJobs");
    expect(channels).toContain("shouldCancelPendingWhatsAppJobs");
    expect(channels).toContain("enabled:");
  });

  it("keeps WhatsApp credentials write-only in channel UI (password inputs)", () => {
    const ui = read("src/components/admissions/automation/channels-workspace.tsx");
    expect(ui).toContain('name="secret_access_token"');
    expect(ui).toContain('type="password"');
    expect(ui).toContain("liveEnabled");
    expect(ui).toContain("wabaId");
    expect(ui).not.toMatch(/defaultValue=\{.*access_token/i);
  });
});
