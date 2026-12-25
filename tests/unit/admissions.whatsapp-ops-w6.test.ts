import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  classifyWhatsAppJobDeliveryBucket,
  evaluateWhatsAppStaffRetryEligibility,
  isWhatsAppJobStuck,
  isWhatsAppPermanentFailureCategory,
  isWhatsAppWebhookBacklogged,
  sanitizeWhatsAppOpsErrorMessage,
  sanitizeWhatsAppProviderErrorCode,
  sanitizeWhatsAppWebhookEnvelopeForPersistence,
} from "@/lib/admissions/communications/whatsapp-ops-policy";

const root = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("WhatsApp ops policy (W6)", () => {
  it("classifies permanent vs retryable failure categories", () => {
    expect(isWhatsAppPermanentFailureCategory("AUTH_ERROR")).toBe(true);
    expect(isWhatsAppPermanentFailureCategory("INVALID_DATA")).toBe(true);
    expect(isWhatsAppPermanentFailureCategory("OPTED_OUT")).toBe(true);
    expect(isWhatsAppPermanentFailureCategory("RATE_LIMITED")).toBe(false);
    expect(isWhatsAppPermanentFailureCategory("PROVIDER_ERROR")).toBe(false);
  });

  it("blocks staff retry for permanent categories and diagnostics", () => {
    expect(
      evaluateWhatsAppStaffRetryEligibility({
        status: "FAILED",
        attemptCount: 1,
        lastErrorCategory: "AUTH_ERROR",
      }).eligible,
    ).toBe(false);
    expect(
      evaluateWhatsAppStaffRetryEligibility({
        status: "FAILED",
        attemptCount: 2,
        lastErrorCategory: "RATE_LIMITED",
      }).eligible,
    ).toBe(true);
    expect(
      evaluateWhatsAppStaffRetryEligibility({
        status: "FAILED",
        attemptCount: 1,
        isDiagnostic: true,
      }).eligible,
    ).toBe(false);
  });

  it("detects stuck processing and webhook backlog", () => {
    const now = new Date("2026-11-11T12:00:00.000Z");
    expect(
      isWhatsAppJobStuck({
        status: "PROCESSING",
        updatedAt: "2026-11-11T11:00:00.000Z",
        now,
        stuckSeconds: 600,
      }),
    ).toBe(true);
    expect(
      isWhatsAppJobStuck({
        status: "PROCESSING",
        updatedAt: "2026-11-11T11:55:00.000Z",
        now,
        stuckSeconds: 600,
      }),
    ).toBe(false);
    expect(
      isWhatsAppWebhookBacklogged({
        processStatus: "FAILED",
        receivedAt: "2026-11-11T11:00:00.000Z",
        now,
        backlogSeconds: 900,
      }),
    ).toBe(true);
  });

  it("separates provider-accepted SENT from delivered/read", () => {
    expect(
      classifyWhatsAppJobDeliveryBucket({
        status: "SENT",
        providerMessageId: "wamid.1",
        attemptCount: 1,
      }),
    ).toBe("provider_accepted");
    expect(
      classifyWhatsAppJobDeliveryBucket({
        status: "DELIVERED",
        providerMessageId: "wamid.1",
        attemptCount: 1,
      }),
    ).toBe("delivered");
    expect(
      classifyWhatsAppJobDeliveryBucket({
        status: "PENDING",
        attemptCount: 0,
      }),
    ).toBe("pending");
  });

  it("sanitizes provider codes and strips bearer tokens from messages", () => {
    expect(sanitizeWhatsAppProviderErrorCode(190)).toBe("190");
    expect(sanitizeWhatsAppProviderErrorCode("bad code!")).toBe("badcode");
    expect(sanitizeWhatsAppOpsErrorMessage("Bearer EAA123 secret access_token=abc&x=1")).toContain(
      "[REDACTED]",
    );
    expect(sanitizeWhatsAppOpsErrorMessage("Bearer EAA123")).not.toContain("EAA123");
  });

  it("redacts inbound bodies in webhook envelopes for persistence", () => {
    const sanitized = sanitizeWhatsAppWebhookEnvelopeForPersistence({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id: "wamid.1", type: "text", text: { body: "secret student text" } }],
                statuses: [{ id: "wamid.2", status: "delivered" }],
              },
            },
          ],
        },
      ],
    });
    expect(sanitized).not.toBeNull();
    const json = JSON.stringify(sanitized);
    expect(json).toContain("[REDACTED]");
    expect(json).not.toContain("secret student text");
    expect(json).toContain("delivered");
  });
});

describe("WhatsApp ops wiring (W6 static)", () => {
  it("ships additive ops migration without enabling live WhatsApp", () => {
    const sql = read("supabase/migrations/20261111190000_admissions_whatsapp_ops_monitoring.sql");
    expect(sql).toContain("sanitized_envelope");
    expect(sql).toContain("admission_whatsapp_ops_alerts");
    expect(sql).toContain("is_admissions_lead_ops_manager()");
    expect(sql).not.toContain("live_enabled = true");
  });

  it("wires ops dashboard, retry gates, webhook replay, and kill-switch disable-only", () => {
    const service = read("src/server/services/admissions/communications/whatsapp-ops.ts");
    const actions = read("src/server/actions/admissions-communications.ts");
    const page = read("src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx");
    const inbound = read("src/server/services/admissions/communications/whatsapp-inbound.ts");
    expect(service).toContain("getWhatsAppOpsDashboard");
    expect(service).toContain("retryWhatsAppJobWithOpsGates");
    expect(service).toContain("replayWhatsAppWebhookEvent");
    expect(service).toContain("Enabling live WhatsApp from ops monitoring is blocked");
    expect(actions).toContain("disableWhatsAppLiveKillSwitchAction");
    expect(actions).toContain("replayWhatsAppWebhookEventAction");
    expect(page).toContain("getWhatsAppOpsDashboard");
    expect(inbound).toContain("persistWhatsAppWebhookSanitizedEnvelope");
  });

  it("does not introduce a second kill switch field", () => {
    const service = read("src/server/services/admissions/communications/whatsapp-ops.ts");
    expect(service).toContain("live_enabled");
    expect(service).toContain("upsertCommunicationChannelConfig");
    expect(service).not.toContain("emergency_kill_switch_v2");
  });
});
