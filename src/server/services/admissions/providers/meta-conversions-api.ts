import "server-only";

import {
  decideMetaCapiEnqueue,
  parseMetaCapiConfig,
  type MetaCapiEligibleEvent,
} from "@/lib/admissions/meta-conversions-api";
import { logger } from "@/lib/logger/logger";

/**
 * Opt-in Meta Conversions API enqueue gate.
 *
 * Always no-ops unless integration config explicitly enables CAPI.
 * Does not call Meta, does not hash or transmit student PII in this phase.
 */
export async function enqueueMetaConversionEvent(input: {
  institutionId: string;
  integrationConfig: unknown;
  eventName: MetaCapiEligibleEvent;
  externalLeadId: string | null | undefined;
  consentGranted: boolean;
  occurrence?: string | null;
}): Promise<{ queued: false; reason: string } | { queued: true; eventId: string; note: string }> {
  const config = parseMetaCapiConfig(input.integrationConfig);
  const decision = decideMetaCapiEnqueue({
    config,
    eventName: input.eventName,
    institutionId: input.institutionId,
    externalLeadId: input.externalLeadId,
    consentGranted: input.consentGranted,
    occurrence: input.occurrence,
  });
  if (!decision.ok) {
    return { queued: false, reason: decision.reason };
  }
  logger.info("Meta CAPI event gated (transport not activated)", {
    institutionId: input.institutionId,
    eventName: input.eventName,
    eventId: decision.eventId,
  });
  return {
    queued: true,
    eventId: decision.eventId,
    note: "CAPI transport disabled pending Meta permission approval; event id reserved for dedupe.",
  };
}
