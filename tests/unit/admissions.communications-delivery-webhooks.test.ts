/**
 * Delivery-status callbacks for Admissions communications: WhatsApp status
 * webhooks must be Meta-signed for the institution's app secret and scoped to
 * its phone number id; Resend callbacks update Admissions email jobs when no
 * notification delivery matches.
 */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const INSTITUTION_ID = "11111111-1111-4111-8111-111111111111";

const state = vi.hoisted(() => ({
  institutionId: "11111111-1111-4111-8111-111111111111",
  channel: {
    channelId: "channel-1",
    enabled: true,
    secrets: { app_secret: "meta-app-secret-for-tests" } as Record<string, string>,
    config: { phone_number_id: "PN-1" } as Record<string, unknown>,
  },
  deliveryRow: null as null | { id: string; status: string; provider_event_id: string | null },
  jobRows: [] as Array<{ id: string }>,
  calls: [] as Array<{ table: string; op: string; args: unknown[] }>,
}));

const updateJobDeliveryStatus = vi.hoisted(() => vi.fn(async () => undefined));
const applyEmailJobDeliveryStatus = vi.hoisted(() => vi.fn(async () => "UPDATED" as const));
const processWhatsAppInboundWebhook = vi.hoisted(() =>
  vi.fn(async () => ({
    ok: true as const,
    duplicateWebhook: false,
    inboundProcessed: 0,
    inboundDuplicates: 0,
    statusesProcessed: 1,
  })),
);

vi.mock("@/lib/env/server", () => ({
  getServerEnv: () => ({ RESEND_WEBHOOK_SECRET: "whsec_test" }),
  isServiceRoleConfigured: () => true,
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    from(table: string) {
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "update", "eq", "in", "not"]) {
        builder[op] = (...args: unknown[]) => {
          state.calls.push({ table, op, args });
          return builder;
        };
      }
      builder.maybeSingle = async () => ({
        data:
          table === "email_deliveries"
            ? state.deliveryRow
            : table === "institutions"
              ? { id: state.institutionId }
              : null,
        error: null,
      });
      builder.then = (resolve: (value: unknown) => unknown) =>
        resolve({ data: table === "admission_communication_jobs" ? state.jobRows : null, error: null });
      return builder;
    },
  }),
}));

vi.mock("@/server/authz/admissions", () => ({ requireAdmissionsLeadOpsManager: vi.fn() }));
vi.mock("@/server/db/authenticated-client", () => ({ createAuthenticatedServerClient: vi.fn() }));

vi.mock("@/server/services/admissions/communications/channels", () => ({
  loadCommunicationChannelSecrets: vi.fn(async () => state.channel),
}));

vi.mock("@/server/services/admissions/communications/jobs", () => ({
  updateJobDeliveryStatus,
  applyEmailJobDeliveryStatus,
}));

vi.mock("@/server/services/admissions/communications/whatsapp-inbound", () => ({
  processWhatsAppInboundWebhook,
}));

function statusPayload(phoneNumberId: string, status = "delivered") {
  return JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: phoneNumberId },
              statuses: [{ id: "wamid.1", status }],
            },
          },
        ],
      },
    ],
  });
}

function sign(body: string, secret = state.channel.secrets.app_secret) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

async function postWhatsApp(body: string, signature: string | null) {
  const { POST } = await import("@/app/api/webhooks/admissions/whatsapp/[institutionId]/route");
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== null) headers.set("x-hub-signature-256", signature);
  const request = new Request(`https://example.test/api/webhooks/admissions/whatsapp/${INSTITUTION_ID}`, {
    method: "POST",
    headers,
    body,
  });
  return POST(request, { params: Promise.resolve({ institutionId: INSTITUTION_ID }) });
}

beforeEach(() => {
  state.channel = {
    channelId: "channel-1",
    enabled: true,
    secrets: { app_secret: "meta-app-secret-for-tests" },
    config: { phone_number_id: "PN-1" },
  };
  state.deliveryRow = null;
  state.jobRows = [];
  state.calls = [];
  updateJobDeliveryStatus.mockClear();
  applyEmailJobDeliveryStatus.mockClear();
  processWhatsAppInboundWebhook.mockClear();
  processWhatsAppInboundWebhook.mockResolvedValue({
    ok: true,
    duplicateWebhook: false,
    inboundProcessed: 0,
    inboundDuplicates: 0,
    statusesProcessed: 1,
  });
});

describe("WhatsApp delivery status webhook", () => {
  it("rejects unsigned status callbacks without touching jobs", async () => {
    const response = await postWhatsApp(statusPayload("PN-1"), null);
    expect(response.status).toBe(401);
    expect(processWhatsAppInboundWebhook).not.toHaveBeenCalled();
  });

  it("rejects callbacks signed with a different secret", async () => {
    const body = statusPayload("PN-1");
    const response = await postWhatsApp(body, sign(body, "some-other-app-secret"));
    expect(response.status).toBe(401);
    expect(processWhatsAppInboundWebhook).not.toHaveBeenCalled();
  });

  it("rejects callbacks when the institution has no app secret configured", async () => {
    state.channel.secrets = {};
    const body = statusPayload("PN-1");
    const response = await postWhatsApp(body, sign(body, "meta-app-secret-for-tests"));
    expect(response.status).toBe(401);
    expect(processWhatsAppInboundWebhook).not.toHaveBeenCalled();
  });

  it("applies a correctly signed status for the institution's phone number", async () => {
    const body = statusPayload("PN-1");
    const response = await postWhatsApp(body, sign(body));
    expect(response.status).toBe(200);
    expect(processWhatsAppInboundWebhook).toHaveBeenCalledWith(
      expect.objectContaining({
        institutionId: INSTITUTION_ID,
        phoneNumberIdExpected: "PN-1",
        rawBody: body,
      }),
    );
  });

  it("still forwards signed payloads when phone ids differ (processor scopes events)", async () => {
    const body = statusPayload("PN-OTHER");
    const response = await postWhatsApp(body, sign(body));
    expect(response.status).toBe(200);
    expect(processWhatsAppInboundWebhook).toHaveBeenCalled();
  });

  it("returns 400 for a signed but malformed body", async () => {
    const body = "{not json";
    const response = await postWhatsApp(body, sign(body));
    expect(response.status).toBe(400);
    expect(processWhatsAppInboundWebhook).not.toHaveBeenCalled();
  });
});

describe("Resend webhook → Admissions email jobs", () => {
  it("routes delivered events with no email_deliveries row to Admissions email jobs", async () => {
    const { applyResendWebhook } = await import("@/server/services/email/webhook");
    const result = await applyResendWebhook({ type: "email.delivered", data: { email_id: "re_1" } });
    expect(applyEmailJobDeliveryStatus).toHaveBeenCalledWith({ providerMessageId: "re_1", status: "DELIVERED" });
    expect(result).toEqual({ applied: true, reason: "UPDATED" });
  });

  it("routes hard bounces and ignores soft bounces", async () => {
    const { applyResendWebhook } = await import("@/server/services/email/webhook");
    await applyResendWebhook({ type: "email.bounced", data: { email_id: "re_2", bounce: { type: "hard" } } });
    expect(applyEmailJobDeliveryStatus).toHaveBeenCalledWith({ providerMessageId: "re_2", status: "BOUNCED" });

    applyEmailJobDeliveryStatus.mockClear();
    const soft = await applyResendWebhook({
      type: "email.bounced",
      data: { email_id: "re_3", bounce: { type: "soft" } },
    });
    expect(soft).toEqual({ applied: false, reason: "IGNORED" });
    expect(applyEmailJobDeliveryStatus).not.toHaveBeenCalled();
  });

  it("keeps notification deliveries on email_deliveries and never touches Admissions jobs for them", async () => {
    state.deliveryRow = { id: "delivery-1", status: "PROVIDER_ACCEPTED", provider_event_id: null };
    const { applyResendWebhook } = await import("@/server/services/email/webhook");
    const result = await applyResendWebhook({ type: "email.delivered", data: { email_id: "re_4" } });
    expect(result).toEqual({ applied: true, reason: "UPDATED" });
    expect(applyEmailJobDeliveryStatus).not.toHaveBeenCalled();
  });

  it("reports NOT_FOUND when neither table knows the message id", async () => {
    applyEmailJobDeliveryStatus.mockResolvedValueOnce("NOT_FOUND" as never);
    const { applyResendWebhook } = await import("@/server/services/email/webhook");
    const result = await applyResendWebhook({ type: "email.delivered", data: { email_id: "re_5" } });
    expect(result).toEqual({ applied: false, reason: "NOT_FOUND" });
  });
});

describe("applyEmailJobDeliveryStatus", () => {
  async function actualJobs() {
    return vi.importActual<typeof import("@/server/services/admissions/communications/jobs")>(
      "@/server/services/admissions/communications/jobs",
    );
  }

  it("only moves SENT email jobs matching the provider message id to DELIVERED", async () => {
    state.jobRows = [{ id: "job-1" }];
    const { applyEmailJobDeliveryStatus: apply } = await actualJobs();
    await expect(apply({ providerMessageId: "re_1", status: "DELIVERED" })).resolves.toBe("UPDATED");

    const jobCalls = state.calls.filter((call) => call.table === "admission_communication_jobs");
    const update = jobCalls.find((call) => call.op === "update");
    expect(update?.args[0]).toMatchObject({ status: "DELIVERED" });
    const filters = jobCalls.filter((call) => call.op === "eq").map((call) => call.args);
    expect(filters).toEqual(
      expect.arrayContaining([
        ["channel", "EMAIL"],
        ["provider_message_id", "re_1"],
        ["status", "SENT"],
      ]),
    );
  });

  it("marks a hard bounce as a terminal FAILED job that is never re-claimed", async () => {
    state.jobRows = [{ id: "job-2" }];
    const { applyEmailJobDeliveryStatus: apply } = await actualJobs();
    await apply({ providerMessageId: "re_2", status: "BOUNCED" });
    const update = state.calls.find(
      (call) => call.table === "admission_communication_jobs" && call.op === "update",
    );
    expect(update?.args[0]).toMatchObject({
      status: "FAILED",
      next_attempt_at: null,
      last_error_category: "PERMANENT_FAILURE",
    });
  });

  it("returns NOT_FOUND when no SENT email job matches", async () => {
    state.jobRows = [];
    const { applyEmailJobDeliveryStatus: apply } = await actualJobs();
    await expect(apply({ providerMessageId: "re_x", status: "DELIVERED" })).resolves.toBe("NOT_FOUND");
  });
});
