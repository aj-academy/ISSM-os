/**
 * Inbound email → CRM association rules (pure, provider-agnostic).
 * Ambiguous matches are always quarantined — never guessed.
 */

import type { ParsedInboundEmailIdentity } from "@/lib/email/inbound-feature";

export const INBOUND_ATTACHMENT_MAX_COUNT = 10;
export const INBOUND_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB advisory limit

export type InboundAssociationCandidate = {
  institutionId: string;
  recordType: "LEAD" | "STUDENT" | "UNKNOWN";
  recordId: string;
  matchReason: "IN_REPLY_TO" | "EXACT_FROM_EMAIL" | "TO_ADDRESS_ROUTE";
};

export type InboundAssociationDecision =
  | {
      outcome: "ASSOCIATED";
      institutionId: string;
      recordType: "LEAD" | "STUDENT";
      recordId: string;
      matchReason: InboundAssociationCandidate["matchReason"];
    }
  | {
      outcome: "QUARANTINED";
      reason:
        | "NO_CANDIDATES"
        | "AMBIGUOUS_MULTI_MATCH"
        | "CROSS_INSTITUTION_CONFLICT"
        | "UNRECOGNIZED_SENDER"
        | "MISSING_FROM"
        | "ATTACHMENT_POLICY";
      candidateCount: number;
    }
  | { outcome: "DUPLICATE"; providerMessageId: string };

export type InboundRoutingMapEntry = {
  /** Normalized inbound mailbox (to-address). */
  toEmail: string;
  institutionId: string;
};

export function normalizeMessageId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/^<|>$/g, "").slice(0, 300);
}

export function parseReferencesHeader(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\s+/)
    .map((part) => normalizeMessageId(part))
    .filter((part): part is string => Boolean(part))
    .slice(0, 20);
}

/**
 * Decide association from pre-fetched candidates for one inbound message.
 * Callers must only pass candidates already scoped by verified routing / threading.
 */
export function decideInboundAssociation(input: {
  identity: ParsedInboundEmailIdentity;
  candidates: InboundAssociationCandidate[];
  alreadyProcessedProviderIds?: ReadonlySet<string>;
  attachmentCount?: number;
  attachmentBytesTotal?: number;
}): InboundAssociationDecision {
  if (input.alreadyProcessedProviderIds?.has(input.identity.providerMessageId)) {
    return { outcome: "DUPLICATE", providerMessageId: input.identity.providerMessageId };
  }

  const attachmentCount = input.attachmentCount ?? (input.identity.hasAttachments ? 1 : 0);
  const attachmentBytes = input.attachmentBytesTotal ?? 0;
  if (attachmentCount > INBOUND_ATTACHMENT_MAX_COUNT || attachmentBytes > INBOUND_ATTACHMENT_MAX_BYTES) {
    return { outcome: "QUARANTINED", reason: "ATTACHMENT_POLICY", candidateCount: input.candidates.length };
  }

  if (!input.identity.fromEmail) {
    return { outcome: "QUARANTINED", reason: "MISSING_FROM", candidateCount: 0 };
  }

  if (input.candidates.length === 0) {
    return {
      outcome: "QUARANTINED",
      reason: input.identity.fromEmail ? "UNRECOGNIZED_SENDER" : "NO_CANDIDATES",
      candidateCount: 0,
    };
  }

  const institutionIds = new Set(input.candidates.map((c) => c.institutionId));
  if (institutionIds.size > 1) {
    return {
      outcome: "QUARANTINED",
      reason: "CROSS_INSTITUTION_CONFLICT",
      candidateCount: input.candidates.length,
    };
  }

  if (input.candidates.length > 1) {
    // Prefer unique In-Reply-To hits when present.
    const threadHits = input.candidates.filter((c) => c.matchReason === "IN_REPLY_TO");
    if (threadHits.length === 1 && threadHits[0].recordType !== "UNKNOWN") {
      return {
        outcome: "ASSOCIATED",
        institutionId: threadHits[0].institutionId,
        recordType: threadHits[0].recordType,
        recordId: threadHits[0].recordId,
        matchReason: threadHits[0].matchReason,
      };
    }
    return {
      outcome: "QUARANTINED",
      reason: "AMBIGUOUS_MULTI_MATCH",
      candidateCount: input.candidates.length,
    };
  }

  const only = input.candidates[0];
  if (only.recordType === "UNKNOWN") {
    return { outcome: "QUARANTINED", reason: "UNRECOGNIZED_SENDER", candidateCount: 1 };
  }

  return {
    outcome: "ASSOCIATED",
    institutionId: only.institutionId,
    recordType: only.recordType,
    recordId: only.recordId,
    matchReason: only.matchReason,
  };
}

/** Resolve institution from configured inbound mailbox map (exact email match). */
export function resolveInstitutionFromInboundRoute(
  toEmail: string | null,
  routingMap: readonly InboundRoutingMapEntry[],
): string | null {
  if (!toEmail) return null;
  const normalized = toEmail.trim().toLowerCase();
  const hits = routingMap.filter((entry) => entry.toEmail.trim().toLowerCase() === normalized);
  if (hits.length !== 1) return null;
  return hits[0].institutionId;
}
