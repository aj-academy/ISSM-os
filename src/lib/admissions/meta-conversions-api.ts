/**
 * Meta Conversions API (CAPI) helpers — pure, disabled-by-default contract.
 *
 * No network I/O. Does not transmit PII. Callers must keep activation off
 * until Meta permissions, tokens, and privacy/consent review are approved.
 */

export const META_CAPI_ELIGIBLE_EVENTS = [
  "Lead",
  "CompleteRegistration",
  "Purchase",
  "SubmitApplication",
] as const;

export type MetaCapiEligibleEvent = (typeof META_CAPI_ELIGIBLE_EVENTS)[number];

export type MetaCapiActivationConfig = {
  /** Master switch — must be explicitly true to enqueue outbound events. */
  enabled: boolean;
  /** Pixel / dataset id (no secrets). */
  pixelId: string | null;
  /** Allowed event names for this institution. */
  allowedEvents: readonly MetaCapiEligibleEvent[];
  /** Require documented consent flag before send. */
  requireConsent: boolean;
};

export const META_CAPI_DEFAULT_CONFIG: MetaCapiActivationConfig = {
  enabled: false,
  pixelId: null,
  allowedEvents: ["Lead"],
  requireConsent: true,
};

export function parseMetaCapiConfig(raw: unknown): MetaCapiActivationConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const allowed = Array.isArray(cfg.capi_allowed_events)
    ? cfg.capi_allowed_events.filter(
        (e): e is MetaCapiEligibleEvent =>
          typeof e === "string" && (META_CAPI_ELIGIBLE_EVENTS as readonly string[]).includes(e),
      )
    : [...META_CAPI_DEFAULT_CONFIG.allowedEvents];
  return {
    enabled: cfg.capi_enabled === true,
    pixelId: typeof cfg.capi_pixel_id === "string" && cfg.capi_pixel_id.trim() ? cfg.capi_pixel_id.trim() : null,
    allowedEvents: allowed.length > 0 ? allowed : META_CAPI_DEFAULT_CONFIG.allowedEvents,
    requireConsent: cfg.capi_require_consent !== false,
  };
}

/** Stable event id for Meta dedupe (event_id). Never includes PII. */
export function buildMetaCapiEventId(input: {
  institutionId: string;
  eventName: MetaCapiEligibleEvent;
  externalLeadId: string;
  occurrence?: string | null;
}): string {
  const occurrence = (input.occurrence ?? "1").trim() || "1";
  return `issm:${input.institutionId}:${input.eventName}:${input.externalLeadId}:${occurrence}`;
}

export type MetaCapiEnqueueDecision =
  | { ok: true; eventId: string }
  | {
      ok: false;
      reason:
        | "CAPI_DISABLED"
        | "CAPI_PIXEL_MISSING"
        | "CAPI_EVENT_NOT_ALLOWED"
        | "CAPI_CONSENT_REQUIRED"
        | "CAPI_EXTERNAL_ID_MISSING";
    };

/**
 * Gatekeeper for outbound CAPI. Returns a deterministic event id when allowed;
 * never performs network I/O.
 */
export function decideMetaCapiEnqueue(input: {
  config: MetaCapiActivationConfig;
  eventName: MetaCapiEligibleEvent;
  institutionId: string;
  externalLeadId: string | null | undefined;
  consentGranted: boolean;
  occurrence?: string | null;
}): MetaCapiEnqueueDecision {
  if (!input.config.enabled) return { ok: false, reason: "CAPI_DISABLED" };
  if (!input.config.pixelId) return { ok: false, reason: "CAPI_PIXEL_MISSING" };
  if (!input.config.allowedEvents.includes(input.eventName)) {
    return { ok: false, reason: "CAPI_EVENT_NOT_ALLOWED" };
  }
  if (input.config.requireConsent && !input.consentGranted) {
    return { ok: false, reason: "CAPI_CONSENT_REQUIRED" };
  }
  const externalLeadId = input.externalLeadId?.trim() || "";
  if (!externalLeadId) return { ok: false, reason: "CAPI_EXTERNAL_ID_MISSING" };
  return {
    ok: true,
    eventId: buildMetaCapiEventId({
      institutionId: input.institutionId,
      eventName: input.eventName,
      externalLeadId,
      occurrence: input.occurrence,
    }),
  };
}
