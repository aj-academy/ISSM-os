import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  WHATSAPP_GRAPH_API_VERSION_DEFAULT,
  WHATSAPP_GRAPH_API_VERSION_LATEST_DOCUMENTED,
  classifyWhatsAppProviderError,
  customerServiceWindowExpiresAt,
  evaluateWhatsAppSendGate,
  isApprovedWhatsAppTemplateName,
  isSafeWhatsAppMediaLink,
  isValidWhatsAppE164,
  isWhatsAppCustomerServiceWindowOpen,
  normalizeWhatsAppE164,
  parseWhatsAppChannelSecurityConfig,
  staffWhatsAppDeliveryLabel,
  type WhatsAppConsentStatus,
} from "@/lib/admissions/communications/whatsapp-security";
import {
  isForbiddenWhatsAppDiagnosticPattern,
  isWhatsAppDiagnosticRecipientAllowed,
  manualWhatsAppJobIdempotencyKey,
  resolveWhatsAppDiagnosticAllowlist,
  whatsappDiagnosticJobIdempotencyKey,
} from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import { staffCommunicationDeliveryLabel } from "@/lib/admissions/staff-email-status";
import { postWhatsAppGraphMessage } from "@/server/services/admissions/communications/whatsapp";

describe("WhatsApp W2 Cloud API policy", () => {
  it("keeps Graph pin at v26 while documenting v27", () => {
    expect(WHATSAPP_GRAPH_API_VERSION_DEFAULT).toBe("v26.0");
    expect(WHATSAPP_GRAPH_API_VERSION_LATEST_DOCUMENTED).toBe("v27.0");
    expect(parseWhatsAppChannelSecurityConfig({}).graphApiVersion).toBe("v26.0");
  });

  it("validates E.164 recipients and rejects trunk zeros / letters", () => {
    expect(normalizeWhatsAppE164("+919876543210")).toBe("919876543210");
    expect(normalizeWhatsAppE164("919876543210")).toBe("919876543210");
    expect(isValidWhatsAppE164("+1 (650) 555-1212")).toBe(true);
    expect(isValidWhatsAppE164("09876543210")).toBe(false);
    expect(isValidWhatsAppE164("not-a-number")).toBe(false);
    expect(isValidWhatsAppE164("+12")).toBe(false);
  });

  it("enforces customer-service window for session messaging", () => {
    const open = customerServiceWindowExpiresAt(new Date(Date.now() - 60_000));
    const closed = customerServiceWindowExpiresAt(new Date(Date.now() - 25 * 60 * 60 * 1000));
    expect(isWhatsAppCustomerServiceWindowOpen(open)).toBe(true);
    expect(isWhatsAppCustomerServiceWindowOpen(closed)).toBe(false);
    expect(isWhatsAppCustomerServiceWindowOpen(null)).toBe(false);
  });

  it("validates template names and HTTPS media links", () => {
    expect(isApprovedWhatsAppTemplateName("hello_world")).toBe(true);
    expect(isApprovedWhatsAppTemplateName("Hello World")).toBe(false);
    expect(isSafeWhatsAppMediaLink("https://cdn.example.com/a.pdf")).toBe(true);
    expect(isSafeWhatsAppMediaLink("http://insecure.example.com/a.pdf")).toBe(false);
  });

  it("allows diagnostic explicit consent without bypassing kill switches", () => {
    const base = {
      channelEnabled: true,
      liveEnabled: true,
      consentStatus: null as WhatsAppConsentStatus | null,
      hasAccessToken: true,
      hasPhoneNumberId: true,
      diagnosticExplicitConsent: true,
    };
    expect(evaluateWhatsAppSendGate(base).allowed).toBe(true);
    expect(
      evaluateWhatsAppSendGate({ ...base, liveEnabled: false }).allowed,
    ).toBe(false);
    expect(
      evaluateWhatsAppSendGate({
        ...base,
        diagnosticExplicitConsent: false,
        consentStatus: null,
      }),
    ).toMatchObject({ reason: "CONSENT_REQUIRED" });
  });

  it("classifies Meta throttling as retryable and template errors as permanent", () => {
    expect(classifyWhatsAppProviderError({ httpStatus: 429, code: 130429 })).toMatchObject({
      retryable: true,
      category: "RATE_LIMITED",
    });
    expect(classifyWhatsAppProviderError({ httpStatus: 400, code: 132001 })).toMatchObject({
      retryable: false,
      category: "INVALID_DATA",
    });
    expect(classifyWhatsAppProviderError({ httpStatus: 503 })).toMatchObject({
      retryable: true,
      category: "PROVIDER_ERROR",
    });
  });

  it("shows Delivered/Read distinctly for WhatsApp history", () => {
    expect(staffWhatsAppDeliveryLabel({ status: "SENT", providerMessageId: "wamid.1" })).toBe(
      "Sent",
    );
    expect(staffWhatsAppDeliveryLabel({ status: "DELIVERED", providerMessageId: "wamid.1" })).toBe(
      "Delivered",
    );
    expect(staffWhatsAppDeliveryLabel({ status: "READ", providerMessageId: "wamid.1" })).toBe(
      "Read",
    );
    expect(staffWhatsAppDeliveryLabel({ status: "FAILED" })).toBe("Failed");
    expect(
      staffCommunicationDeliveryLabel({
        channel: "WHATSAPP",
        status: "DELIVERED",
        providerMessageId: "wamid.1",
      }),
    ).toBe("Delivered");
    expect(
      staffCommunicationDeliveryLabel({
        channel: "EMAIL",
        status: "DELIVERED",
        providerMessageId: "msg-1",
      }),
    ).toBe("Sent");
  });
});

describe("WhatsApp diagnostic allowlist", () => {
  it("accepts exact E.164 entries only", () => {
    const list = resolveWhatsAppDiagnosticAllowlist(
      "+919876543210|Lab A\n+441234567890\n*@evil.com\nnot-a-phone",
    );
    expect(list.map((e) => e.e164)).toEqual(["919876543210", "441234567890"]);
    expect(isWhatsAppDiagnosticRecipientAllowed("+919876543210", "+919876543210|Lab")).toBe(true);
    expect(isWhatsAppDiagnosticRecipientAllowed("+911111111111", "+919876543210")).toBe(false);
    expect(isForbiddenWhatsAppDiagnosticPattern("*")).toBe(true);
  });

  it("builds stable diagnostic and manual idempotency keys", () => {
    const key = "11111111-1111-4111-8111-111111111111";
    expect(whatsappDiagnosticJobIdempotencyKey(key)).toBe(`qa-wa-diagnostic:${key}`);
    expect(manualWhatsAppJobIdempotencyKey(key)).toBe(`manual-wa:${key}`);
  });
});

describe("WhatsApp Graph adapter (mocked fetch)", () => {
  it("posts template payloads and returns provider message ids", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ messages: [{ id: "wamid.TEST" }] }, { status: 200 }),
    );
    const result = await postWhatsAppGraphMessage({
      phoneNumberId: "PN1",
      graphApiVersion: "v26.0",
      accessToken: "secret-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      body: {
        messaging_product: "whatsapp",
        to: "919876543210",
        type: "template",
        template: { name: "hello_world", language: { code: "en" } },
      },
    });
    expect(result).toEqual({ ok: true, providerMessageId: "wamid.TEST" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const [url, init] = call;
    expect(String(url)).toContain("graph.facebook.com/v26.0/PN1/messages");
    expect(String(init.body)).not.toContain("secret-token");
    const body = JSON.parse(String(init.body)) as {
      type: string;
      template: { name: string };
    };
    expect(body.type).toBe("template");
    expect(body.template.name).toBe("hello_world");
  });

  it("maps provider timeouts as retryable", async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    });
    const result = await postWhatsAppGraphMessage({
      phoneNumberId: "PN1",
      graphApiVersion: "v26.0",
      accessToken: "token",
      timeoutMs: 5,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      body: { messaging_product: "whatsapp", to: "919876543210", type: "text" },
    });
    expect(result).toMatchObject({ ok: false, retryable: true, category: "PROVIDER_TIMEOUT" });
  });

  it("maps Meta error codes without exposing tokens", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        { error: { message: "Template does not exist", code: 132001 } },
        { status: 400 },
      ),
    );
    const result = await postWhatsAppGraphMessage({
      phoneNumberId: "PN1",
      graphApiVersion: "v26.0",
      accessToken: "token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      body: { messaging_product: "whatsapp", to: "919876543210", type: "template" },
    });
    expect(result).toMatchObject({ ok: false, retryable: false, category: "INVALID_DATA" });
  });
});
