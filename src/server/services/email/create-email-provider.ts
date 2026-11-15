import "server-only";

import { resolveEmailProviderKind } from "@/lib/env/server";
import type { EmailProvider, ProviderResult } from "@/server/services/email/provider";
import { ResendProvider } from "@/server/services/email/resend-provider";
import { SmtpProvider, type SmtpProviderOptions } from "@/server/services/email/smtp-provider";
import type { Transporter } from "nodemailer";

export type CreateEmailProviderOptions = {
  /** Overrides RESEND_API_KEY when EMAIL_PROVIDER=resend (e.g. institution key). */
  apiKey?: string;
  /** Injected SMTP transport for unit tests. Never log auth. */
  transporter?: Transporter;
};

class ConfigurationErrorProvider implements EmailProvider {
  constructor(private readonly message: string) {}

  async send(): Promise<ProviderResult> {
    return {
      ok: false,
      retryable: false,
      code: "NOT_CONFIGURED",
      message: this.message,
    };
  }
}

/**
 * Select Resend or SMTP from EMAIL_PROVIDER.
 * Invalid value → fail-closed (does not invent a transport).
 * Explicit `smtp` never falls through to Resend.
 * Empty EMAIL_PROVIDER still resolves to Resend for legacy deployments that
 * already set RESEND_* only; Production college SMTP must set EMAIL_PROVIDER=smtp.
 */
export function createEmailProvider(options: CreateEmailProviderOptions = {}): EmailProvider {
  const kind = resolveEmailProviderKind();
  if (kind === "invalid") {
    return new ConfigurationErrorProvider("Invalid EMAIL_PROVIDER. Use resend or smtp.");
  }
  if (kind === "smtp") {
    const smtpOptions: SmtpProviderOptions = {};
    if (options.transporter) smtpOptions.transporter = options.transporter;
    return new SmtpProvider(smtpOptions);
  }
  return new ResendProvider({ apiKey: options.apiKey });
}
