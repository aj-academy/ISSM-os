export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
  /** Overrides EMAIL_FROM (e.g. an institution's configured sender). */
  from?: string;
  replyTo?: string;
};

export type ProviderResult =
  | { ok: true; status: "PROVIDER_ACCEPTED"; providerMessageId: string | null }
  | { ok: false; retryable: boolean; code: string; message: string };

export interface EmailProvider {
  send(message: EmailMessage): Promise<ProviderResult>;
}
