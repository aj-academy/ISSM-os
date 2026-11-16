import "server-only";

import {
  decideInboundAssociation,
  resolveInstitutionFromInboundRoute,
  type InboundAssociationCandidate,
  type InboundAssociationDecision,
  type InboundRoutingMapEntry,
} from "@/lib/email/inbound-association";
import {
  inboundCrmRemark,
  type ParsedInboundEmailIdentity,
} from "@/lib/email/inbound-feature";
import { logger } from "@/lib/logger/logger";

/**
 * Process authenticated inbound identity into an association decision.
 * Does not persist CRM rows here — persistence requires applied migration + routing map.
 * Never logs or returns message bodies.
 */
export function processInboundEmailIdentity(input: {
  identity: ParsedInboundEmailIdentity;
  routingMap?: readonly InboundRoutingMapEntry[];
  candidates?: InboundAssociationCandidate[];
  alreadyProcessedProviderIds?: ReadonlySet<string>;
}): {
  decision: InboundAssociationDecision;
  remark: string;
  routedInstitutionId: string | null;
} {
  const routingMap = input.routingMap ?? readInboundRoutingMapFromEnv();
  const routedInstitutionId = resolveInstitutionFromInboundRoute(input.identity.toEmail, routingMap);

  let candidates = input.candidates ?? [];
  if (routedInstitutionId && candidates.length === 0 && input.identity.fromEmail) {
    // Without a DB lookup (disabled until activation), do not invent candidates.
    candidates = [];
  }

  const decision = decideInboundAssociation({
    identity: input.identity,
    candidates,
    alreadyProcessedProviderIds: input.alreadyProcessedProviderIds,
    attachmentCount: input.identity.attachmentCount,
    attachmentBytesTotal: input.identity.attachmentBytesTotal,
  });

  const remark = inboundCrmRemark(input.identity);
  logger.info("Inbound email association decision", {
    providerMessageId: input.identity.providerMessageId,
    outcome: decision.outcome,
    reason: decision.outcome === "QUARANTINED" ? decision.reason : undefined,
    routedInstitutionPresent: Boolean(routedInstitutionId),
    candidateCount: candidates.length,
    remarkLength: remark.length,
  });

  return { decision, remark, routedInstitutionId };
}

/** ISSM_EMAIL_INBOUND_ROUTING_JSON='[{"toEmail":"admissions@example.com","institutionId":"..."}]' */
export function readInboundRoutingMapFromEnv(
  raw: string | undefined | null = process.env.ISSM_EMAIL_INBOUND_ROUTING_JSON,
): InboundRoutingMapEntry[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: InboundRoutingMapEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const toEmail = String((item as { toEmail?: unknown }).toEmail ?? "").trim().toLowerCase();
      const institutionId = String((item as { institutionId?: unknown }).institutionId ?? "").trim();
      if (!toEmail.includes("@") || !institutionId) continue;
      entries.push({ toEmail, institutionId });
    }
    return entries;
  } catch {
    return [];
  }
}
