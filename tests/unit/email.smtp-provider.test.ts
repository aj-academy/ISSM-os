vi.mock("server-only", () => ({}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "@/server/services/email/provider";

const baseMessage: EmailMessage = {
  to: "applicant@example.com",
  subject: "Application update",
  text: "Hello",
  html: "<p>Hello</p>",
  idempotencyKey: "job-1-attempt-1",
  replyTo: "admissions@example.com",
};

function clearEmailEnv() {
  for (const key of [
    "EMAIL_PROVIDER",
    "RESEND_API_KEY",
    "EMAIL_FROM",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASSWORD",
  ]) {
    vi.stubEnv(key, "");
  }
}

describe("email provider factory + SMTP", () => {
  beforeEach(() => {
    clearEmailEnv();
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("EMAIL_PROVIDER=resend (or missing) selects ResendProvider", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "noreply@example.com");
    const factory = await import("@/server/services/email/create-email-provider");
    const resend = await import("@/server/services/email/resend-provider");
    expect(factory.createEmailProvider()).toBeInstanceOf(resend.ResendProvider);

    clearEmailEnv();
    vi.resetModules();
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "noreply@example.com");
    const again = await import("@/server/services/email/create-email-provider");
    const resendAgain = await import("@/server/services/email/resend-provider");
    expect(again.createEmailProvider()).toBeInstanceOf(resendAgain.ResendProvider);
  });

  it("EMAIL_PROVIDER=smtp selects SmtpProvider", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "smtp.gmail.com");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_SECURE", "true");
    vi.stubEnv("SMTP_USER", "sender@example.com");
    vi.stubEnv("SMTP_PASSWORD", "fake-app-password");
    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const factory = await import("@/server/services/email/create-email-provider");
    const smtp = await import("@/server/services/email/smtp-provider");
    expect(factory.createEmailProvider()).toBeInstanceOf(smtp.SmtpProvider);
  });

  it("invalid EMAIL_PROVIDER returns a fail-closed configuration error", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "mailgun");
    const { createEmailProvider } = await import("@/server/services/email/create-email-provider");
    const result = await createEmailProvider().send(baseMessage);
    expect(result).toEqual({
      ok: false,
      retryable: false,
      code: "NOT_CONFIGURED",
      message: "Invalid EMAIL_PROVIDER. Use resend or smtp.",
    });
  });

  it("SMTP missing host fails safely without sending", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_USER", "sender@example.com");
    vi.stubEnv("SMTP_PASSWORD", "fake-app-password");
    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const { SmtpProvider } = await import("@/server/services/email/smtp-provider");
    const result = await new SmtpProvider().send(baseMessage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NOT_CONFIGURED");
      expect(result.retryable).toBe(false);
    }
  });

  it("SMTP missing password fails safely without sending", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "smtp.gmail.com");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_SECURE", "true");
    vi.stubEnv("SMTP_USER", "sender@example.com");
    vi.stubEnv("SMTP_PASSWORD", "");
    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const { SmtpProvider } = await import("@/server/services/email/smtp-provider");
    const result = await new SmtpProvider().send(baseMessage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NOT_CONFIGURED");
      expect(result.message).not.toMatch(/password/i);
    }
  });

  it("SMTP successful send returns normalized PROVIDER_ACCEPTED + message id", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const { SmtpProvider } = await import("@/server/services/email/smtp-provider");
    const sendMail = vi.fn().mockResolvedValue({ messageId: "<smtp-msg-1@localhost>" });
    const provider = new SmtpProvider({
      transporter: { sendMail } as never,
    });
    const result = await provider.send(baseMessage);
    expect(result).toEqual({
      ok: true,
      status: "PROVIDER_ACCEPTED",
      providerMessageId: "<smtp-msg-1@localhost>",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "sender@example.com",
        to: "applicant@example.com",
        subject: "Application update",
        text: "Hello",
        html: "<p>Hello</p>",
        replyTo: "admissions@example.com",
      }),
    );
  });

  it("SMTP auth failure maps to non-retryable FAILED path", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const { SmtpProvider } = await import("@/server/services/email/smtp-provider");
    const authError = Object.assign(new Error("Invalid login: 535"), { code: "EAUTH", responseCode: 535 });
    const sendMail = vi.fn().mockRejectedValue(authError);
    const provider = new SmtpProvider({
      transporter: { sendMail } as never,
    });
    const result = await provider.send(baseMessage);
    expect(result).toEqual({
      ok: false,
      retryable: false,
      code: "401",
      message: "SMTP authentication failed.",
    });
  });

  it("SMTP_PASSWORD is never written by provider source / failure messages", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/server/services/email/smtp-provider.ts", "utf8"),
    );
    expect(source).not.toMatch(/console\.(log|info|debug|warn|error).*SMTP_PASSWORD/);
    expect(source).not.toContain("console.log");

    vi.stubEnv("EMAIL_FROM", "sender@example.com");
    const { SmtpProvider } = await import("@/server/services/email/smtp-provider");
    const secret = "never-log-this-app-password";
    const authError = Object.assign(new Error(`Auth failed for ${secret}`), {
      code: "EAUTH",
      response: `535-5.7.8 Username and Password not accepted ${secret}`,
    });
    const result = await new SmtpProvider({
      transporter: { sendMail: vi.fn().mockRejectedValue(authError) } as never,
    }).send(baseMessage);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).not.toContain(secret);
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("Resend provider still accepts successful API responses (regression)", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "noreply@example.com");
    const { ResendProvider } = await import("@/server/services/email/resend-provider");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "re_abc" }), { status: 200 }),
    );
    const result = await new ResendProvider().send(baseMessage);
    expect(result).toEqual({
      ok: true,
      status: "PROVIDER_ACCEPTED",
      providerMessageId: "re_abc",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer re_test_key",
          "Idempotency-Key": "job-1-attempt-1",
        }),
      }),
    );
  });

  it("parseSmtpSecure and isOutboundEmailConfigured honor provider selection", async () => {
    const { parseSmtpSecure, isOutboundEmailConfigured, isSmtpConfigured } = await import(
      "@/lib/env/server"
    );
    expect(parseSmtpSecure("true")).toBe(true);
    expect(parseSmtpSecure("1")).toBe(true);
    expect(parseSmtpSecure("false")).toBe(false);
    expect(parseSmtpSecure("")).toBe(false);

    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    expect(isOutboundEmailConfigured()).toBe(false);
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_USER", "u@example.com");
    vi.stubEnv("SMTP_PASSWORD", "x");
    vi.stubEnv("EMAIL_FROM", "u@example.com");
    expect(isSmtpConfigured()).toBe(true);
    expect(isOutboundEmailConfigured()).toBe(true);

    clearEmailEnv();
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("EMAIL_FROM", "u@example.com");
    expect(isOutboundEmailConfigured()).toBe(true);
  });

  it("sendCommunicationEmail maps SMTP success and auth failure through admissions adapter", async () => {
    const { sendCommunicationEmail } = await import(
      "@/server/services/admissions/communications/email-adapter"
    );
    const template = {
      id: "t1",
      institution_id: "i1",
      key: "APP_UPDATE",
      name: "Update",
      channel: "EMAIL",
      subject: "Subject {{lead_name}}",
      body_text: "Hi {{lead_name}}",
      body_html: "<p>Hi {{lead_name}}</p>",
      status: "ACTIVE",
      version: 1,
      created_at: "",
      updated_at: "",
    } as never;

    let capturedHtml = "";
    const ok = await sendCommunicationEmail(
      {
        to: "admission@issm.in",
        template,
        vars: { lead_name: "Ada", institution_name: "ISSM Business School" },
        idempotencyKey: "k1",
      },
      {
        send: async (message) => {
          capturedHtml = message.html;
          return {
            ok: true,
            status: "PROVIDER_ACCEPTED",
            providerMessageId: "smtp-1",
          };
        },
      },
    );
    expect(ok).toEqual({ ok: true, providerMessageId: "smtp-1" });
    expect(capturedHtml).toContain("issm-institution-email");
    expect(capturedHtml).toMatch(/cid:issm-institution-logo|\/email\/issm-logo\.png/);
    expect(capturedHtml).toContain("Hi Ada");

    const synthetic = await sendCommunicationEmail(
      {
        to: "admissions-officer-ui@issm.test",
        template,
        vars: { lead_name: "Ada" },
        idempotencyKey: "k-synthetic",
      },
      {
        send: async () => {
          throw new Error("provider must not be called for synthetic recipients");
        },
      },
    );
    expect(synthetic.ok).toBe(false);
    if (!synthetic.ok) {
      expect(synthetic.category).toBe("INVALID_DATA");
      expect(synthetic.message).toMatch(/non-deliverable/i);
    }

    const failed = await sendCommunicationEmail(
      {
        to: "admission@issm.in",
        template,
        vars: { lead_name: "Ada" },
        idempotencyKey: "k2",
      },
      {
        send: async () => ({
          ok: false,
          retryable: false,
          code: "401",
          message: "SMTP authentication failed.",
        }),
      },
    );
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.category).toBe("AUTH_ERROR");
      expect(failed.retryable).toBe(false);
    }
  });
});
