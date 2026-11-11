/**
 * Distinguishes transactional vs promotional outbound mail.
 * Automatic CRM lifecycle mail is transactional. Marketing / campaign mail is promotional
 * and must respect the consent ledger (see consent-policy.ts).
 */

import { evaluateOutboundConsent, type EmailConsentRecord } from "@/lib/email/consent-policy";

export const EMAIL_MESSAGE_CLASSES = ["TRANSACTIONAL", "PROMOTIONAL"] as const;
export type EmailMessageClass = (typeof EMAIL_MESSAGE_CLASSES)[number];

export const EMAIL_ORIGINS = ["AUTOMATIC", "MANUAL"] as const;
export type EmailOrigin = (typeof EMAIL_ORIGINS)[number];

export function isEmailMessageClass(value: string): value is EmailMessageClass {
  return (EMAIL_MESSAGE_CLASSES as readonly string[]).includes(value);
}

export function isEmailOrigin(value: string): value is EmailOrigin {
  return (EMAIL_ORIGINS as readonly string[]).includes(value);
}

/** Default class for admissions automation / record-linked staff sends. */
export function defaultMessageClassForOrigin(_origin: EmailOrigin): EmailMessageClass {
  return "TRANSACTIONAL";
}

/**
 * Promotional sends require explicit marketing consent evidence.
 * Prefer evaluateOutboundConsent with ledger rows when available.
 */
export function assertMessageClassAllowed(input: {
  messageClass: EmailMessageClass;
  marketingConsentGranted: boolean | null;
  consentRecords?: readonly EmailConsentRecord[];
}): { ok: true } | { ok: false; reason: string } {
  if (input.consentRecords) {
    const decision = evaluateOutboundConsent({
      messageClass: input.messageClass,
      records: input.consentRecords,
    });
    return decision.allowed ? { ok: true } : { ok: false, reason: decision.reason };
  }
  if (input.messageClass === "TRANSACTIONAL") return { ok: true };
  if (input.marketingConsentGranted === true) return { ok: true };
  return {
    ok: false,
    reason: "Promotional email requires recorded marketing consent before queueing.",
  };
}
