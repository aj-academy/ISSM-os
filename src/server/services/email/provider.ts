/** Optional inline (CID) or regular attachment for transactional mail. */
export type EmailInlineAttachment = {
  filename: string;
  contentType: string;
  content: Buffer;
  /** When set, referenced from HTML as `cid:<cid>`. */
  cid?: string;
};

export type EmailMessage = {
  to: string;
  /** Optional CC recipients (already policy-validated). */
  cc?: string[];
  /** Optional BCC recipients (already policy-validated). */
  bcc?: string[];
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
  /** Overrides EMAIL_FROM (e.g. an institution's configured sender). */
  from?: string;
  replyTo?: string;
  /** Prefer CID logo attachments for reliable client rendering. */
  attachments?: EmailInlineAttachment[];
};

export type ProviderResult =
  | { ok: true; status: "PROVIDER_ACCEPTED"; providerMessageId: string | null }
  | { ok: false; retryable: boolean; code: string; message: string };

export interface EmailProvider {
  send(message: EmailMessage): Promise<ProviderResult>;
}
