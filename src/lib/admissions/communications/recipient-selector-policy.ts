/**
 * Shared campaign recipient eligibility and de-duplication.
 * Pure helpers — no I/O.
 */

import { isValidCommunicationEmail } from "@/lib/admissions/communications/policy";
import { normalizeWhatsAppE164 } from "@/lib/admissions/communications/whatsapp-security";
import { evaluateOutboundConsent, type EmailConsentRecord } from "@/lib/email/consent-policy";
import { normalizeEmailAddress } from "@/lib/email/manual-composer-policy";

export const RECIPIENT_SELECTOR_CHANNELS = ["EMAIL", "WHATSAPP"] as const;
export type RecipientSelectorChannel = (typeof RECIPIENT_SELECTOR_CHANNELS)[number];

export const RECIPIENT_SNAPSHOT_BATCH_SIZE = 200;
export const RECIPIENT_SNAPSHOT_MAX = 10_000;
export const RECIPIENT_PREVIEW_LIMIT = 25;

export type RecipientExclusionReason =
  | "DELETED"
  | "INVALID"
  | "DUPLICATE"
  | "OPTED_OUT"
  | "NO_CONSENT"
  | "UNAUTHORIZED";

export type RecipientCandidate = {
  leadId: string;
  leadNumber: string;
  displayName: string;
  email: string | null;
  mobile: string | null;
  status: string;
  deletedAt?: string | null;
};

export type RecipientDecision = {
  leadId: string;
  leadNumber: string;
  displayName: string;
  address: string | null;
  eligible: boolean;
  reason: RecipientExclusionReason | null;
};

export type RecipientCountSummary = {
  selected: number;
  eligible: number;
  excluded: number;
  invalid: number;
  duplicate: number;
  optedOut: number;
  noConsent: number;
  deleted: number;
  unauthorized: number;
};

export function normalizeRecipientEmail(raw: string | null | undefined): string | null {
  const value = normalizeEmailAddress(String(raw ?? ""));
  if (!value || !isValidCommunicationEmail(value)) return null;
  return value;
}

export function normalizeRecipientMobile(raw: string | null | undefined): string | null {
  return normalizeWhatsAppE164(raw);
}

export function evaluateEmailCampaignRecipient(input: {
  candidate: RecipientCandidate;
  consents: readonly EmailConsentRecord[];
  seenAddresses: Set<string>;
}): RecipientDecision {
  const base = {
    leadId: input.candidate.leadId,
    leadNumber: input.candidate.leadNumber,
    displayName: input.candidate.displayName,
  };
  if (input.candidate.deletedAt) {
    return { ...base, address: null, eligible: false, reason: "DELETED" };
  }
  const email = normalizeRecipientEmail(input.candidate.email);
  if (!email) {
    return { ...base, address: input.candidate.email, eligible: false, reason: "INVALID" };
  }
  if (input.seenAddresses.has(email)) {
    return { ...base, address: email, eligible: false, reason: "DUPLICATE" };
  }
  const consent = evaluateOutboundConsent({
    messageClass: "PROMOTIONAL",
    records: input.consents,
  });
  if (!consent.allowed) {
    const optedOut = /opted out|revoked/i.test(consent.reason);
    return {
      ...base,
      address: email,
      eligible: false,
      reason: optedOut ? "OPTED_OUT" : "NO_CONSENT",
    };
  }
  input.seenAddresses.add(email);
  return { ...base, address: email, eligible: true, reason: null };
}

export function evaluateWhatsAppCampaignRecipient(input: {
  candidate: RecipientCandidate;
  consentStatus: string | null;
  marketingStatus: string | null;
  seenAddresses: Set<string>;
}): RecipientDecision {
  const base = {
    leadId: input.candidate.leadId,
    leadNumber: input.candidate.leadNumber,
    displayName: input.candidate.displayName,
  };
  if (input.candidate.deletedAt) {
    return { ...base, address: null, eligible: false, reason: "DELETED" };
  }
  const mobile = normalizeRecipientMobile(input.candidate.mobile);
  if (!mobile) {
    return { ...base, address: input.candidate.mobile, eligible: false, reason: "INVALID" };
  }
  if (input.seenAddresses.has(mobile)) {
    return { ...base, address: mobile, eligible: false, reason: "DUPLICATE" };
  }
  const status = String(input.consentStatus ?? "UNKNOWN").toUpperCase();
  const marketing = String(input.marketingStatus ?? "UNKNOWN").toUpperCase();
  if (
    status === "OPTED_OUT" ||
    marketing === "OPTED_OUT" ||
    status === "DENIED" ||
    marketing === "DENIED"
  ) {
    return { ...base, address: mobile, eligible: false, reason: "OPTED_OUT" };
  }
  if (status !== "GRANTED" && marketing !== "GRANTED") {
    return { ...base, address: mobile, eligible: false, reason: "NO_CONSENT" };
  }
  input.seenAddresses.add(mobile);
  return { ...base, address: mobile, eligible: true, reason: null };
}

export function formatRecipientExclusionReason(
  reason: RecipientExclusionReason | null | undefined,
  channel: RecipientSelectorChannel = "EMAIL",
): string {
  switch (reason) {
    case "NO_CONSENT":
      return channel === "WHATSAPP" ? "WhatsApp consent required" : "Email consent required";
    case "OPTED_OUT":
      return channel === "WHATSAPP" ? "Opted out of WhatsApp" : "Opted out of email";
    case "INVALID":
      return channel === "WHATSAPP" ? "Invalid mobile number" : "Invalid email address";
    case "DUPLICATE":
      return "Duplicate contact";
    case "DELETED":
      return "Lead is deleted";
    case "UNAUTHORIZED":
      return "Not available in your scope";
    default:
      return "Excluded";
  }
}

export function summarizeRecipientDecisions(
  decisions: readonly RecipientDecision[],
): RecipientCountSummary {
  const summary: RecipientCountSummary = {
    selected: decisions.length,
    eligible: 0,
    excluded: 0,
    invalid: 0,
    duplicate: 0,
    optedOut: 0,
    noConsent: 0,
    deleted: 0,
    unauthorized: 0,
  };
  for (const row of decisions) {
    if (row.eligible) {
      summary.eligible += 1;
      continue;
    }
    summary.excluded += 1;
    if (row.reason === "INVALID") summary.invalid += 1;
    else if (row.reason === "DUPLICATE") summary.duplicate += 1;
    else if (row.reason === "OPTED_OUT") summary.optedOut += 1;
    else if (row.reason === "NO_CONSENT") summary.noConsent += 1;
    else if (row.reason === "DELETED") summary.deleted += 1;
    else if (row.reason === "UNAUTHORIZED") summary.unauthorized += 1;
  }
  return summary;
}
