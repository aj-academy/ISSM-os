/**
 * Pure consent / preference rules for outbound email.
 * Transactional lifecycle mail may send without marketing consent.
 * Promotional / campaign mail requires an active marketing grant and no opt-out.
 */

import type { EmailMessageClass } from "@/lib/email/message-class";

export const EMAIL_CONSENT_PURPOSES = ["TRANSACTIONAL", "MARKETING", "ALL"] as const;
export type EmailConsentPurpose = (typeof EMAIL_CONSENT_PURPOSES)[number];

export const EMAIL_CONSENT_CHANNELS = ["EMAIL"] as const;
export type EmailConsentChannel = (typeof EMAIL_CONSENT_CHANNELS)[number];

export const EMAIL_CONSENT_SOURCES = [
  "WEB_FORM",
  "STAFF_CAPTURE",
  "IMPORT",
  "PREFERENCE_CENTER",
  "SYSTEM",
] as const;
export type EmailConsentSource = (typeof EMAIL_CONSENT_SOURCES)[number];

export const EMAIL_CONSENT_STATUSES = ["GRANTED", "REVOKED", "EXPIRED"] as const;
export type EmailConsentStatus = (typeof EMAIL_CONSENT_STATUSES)[number];

export type EmailConsentRecord = {
  purpose: EmailConsentPurpose;
  channel: EmailConsentChannel;
  status: EmailConsentStatus;
  source: EmailConsentSource;
  grantedAt: string | null;
  revokedAt: string | null;
  evidenceRef: string | null;
};

export function isActiveMarketingConsent(record: EmailConsentRecord | null | undefined): boolean {
  if (!record) return false;
  if (record.channel !== "EMAIL") return false;
  if (record.status !== "GRANTED") return false;
  if (record.purpose !== "MARKETING" && record.purpose !== "ALL") return false;
  if (record.revokedAt) return false;
  return true;
}

export function isEmailOptedOut(records: readonly EmailConsentRecord[]): boolean {
  return records.some(
    (row) =>
      row.channel === "EMAIL" &&
      row.status === "REVOKED" &&
      (row.purpose === "MARKETING" || row.purpose === "ALL" || row.purpose === "TRANSACTIONAL"),
  );
}

/**
 * Decide whether a send is allowed for the message class given consent evidence.
 * Transactional opt-out of ALL/TRANSACTIONAL suppresses even acknowledgements.
 */
export function evaluateOutboundConsent(input: {
  messageClass: EmailMessageClass;
  records: readonly EmailConsentRecord[];
}): { allowed: true } | { allowed: false; reason: string } {
  const active = input.records.filter((row) => row.status === "GRANTED" && !row.revokedAt);
  const revokedTransactional = input.records.some(
    (row) =>
      row.status === "REVOKED" &&
      row.channel === "EMAIL" &&
      (row.purpose === "TRANSACTIONAL" || row.purpose === "ALL"),
  );
  if (input.messageClass === "TRANSACTIONAL") {
    if (revokedTransactional) {
      return {
        allowed: false,
        reason: "Recipient has revoked transactional email consent.",
      };
    }
    return { allowed: true };
  }

  if (isEmailOptedOut(input.records.filter((r) => r.purpose === "MARKETING" || r.purpose === "ALL"))) {
    // Prefer explicit marketing revocation
  }
  const marketingRevoked = input.records.some(
    (row) =>
      row.status === "REVOKED" &&
      row.channel === "EMAIL" &&
      (row.purpose === "MARKETING" || row.purpose === "ALL"),
  );
  if (marketingRevoked) {
    return { allowed: false, reason: "Recipient has opted out of marketing email." };
  }
  if (!active.some(isActiveMarketingConsent)) {
    return {
      allowed: false,
      reason: "Promotional email requires an active marketing consent record.",
    };
  }
  return { allowed: true };
}

/** Stable idempotency fragment for consent-aware automatic sends. */
export function consentAwareAutomationKey(input: {
  domainEventId: string;
  ruleId: string;
  channel: string;
  recipientKey: string;
}) {
  return `${input.domainEventId}:${input.ruleId}:${input.channel}:${input.recipientKey}`;
}
