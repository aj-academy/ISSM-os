/**
 * Source dimension helpers for Lead 360.
 *
 * FIRST / PRIMARY ACQUISITION — first valid source; never auto-overwritten.
 * LATEST SOURCE — most recent valid attribution/touchpoint (informational).
 * CLOSING / CONVERSION SOURCE — authorised confirmation; independent of latest.
 * APPLICATION CHANNEL — where the application was submitted (not acquisition).
 * OWNER — who manages the lead (independent of all source dimensions).
 */
import type { AdmissionLeadSourceAttributionView } from "@/lib/admissions/lead-source-catalogue";
import {
  admissionLeadSourceLabel,
  type AdmissionLeadListItem,
} from "@/types/admissions";
import type {
  SourceAttributionReceiptInput,
  SourceAttributionTouchpoint,
  SourceAttributionView,
} from "@/lib/admissions/source-attribution";

export type SourceIntelligenceView = SourceAttributionView & {
  closingSourceLabel: string | null;
  closingSourceSetAt: string | null;
  closingSourceNote: string | null;
  applicationChannelLabel: string | null;
  touchpointCount: number;
};

function providerLabel(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return provider.replaceAll("_", " ");
}

export function buildSourceIntelligenceView(input: {
  lead: Pick<
    AdmissionLeadListItem,
    | "id"
    | "lead_number"
    | "source"
    | "external_provider"
    | "external_form_or_campaign"
    | "converted_application_id"
    | "closing_source_id"
    | "closing_source_set_at"
    | "closing_source_note"
  > | null;
  attributions?: AdmissionLeadSourceAttributionView[];
  intakeReceipts?: SourceAttributionReceiptInput[];
  closingSourceLabel?: string | null;
  applicationChannelLabel?: string | null;
}): SourceIntelligenceView {
  const lead = input.lead;
  const attributions = input.attributions ?? [];
  const receipts = input.intakeReceipts ?? [];

  if (!lead) {
    return {
      leadId: null,
      leadNumber: null,
      primarySourceLabel: null,
      primaryFirstSeenAt: null,
      enrollmentAttributionLabel: null,
      latestTouchpointLabel: null,
      latestTouchpointDetail: null,
      additionalSourceLabels: [],
      subsequentTouchpoints: [],
      hasLinkedLead: false,
      closingSourceLabel: null,
      closingSourceSetAt: null,
      closingSourceNote: null,
      applicationChannelLabel: null,
      touchpointCount: 0,
    };
  }

  const primaryAttr = attributions.find((row) => row.is_primary) ?? attributions[0] ?? null;
  const primary =
    primaryAttr?.source_name ??
    (primaryAttr?.source_code ? admissionLeadSourceLabel(primaryAttr.source_code) : null) ??
    admissionLeadSourceLabel(lead.source);

  const additionalSourceLabels = attributions
    .filter((row) => !row.is_primary)
    .map((row) => row.source_name ?? admissionLeadSourceLabel(row.source_code ?? ""))
    .filter(Boolean);

  const subsequentTouchpoints: SourceAttributionTouchpoint[] = [
    ...attributions.map((row) => ({
      label: row.source_name ?? admissionLeadSourceLabel(row.source_code ?? "Source"),
      detail: row.form_or_campaign,
      // APPLICATION is a channel dimension, not an acquisition touchpoint.
      relation: row.is_primary
        ? ("PRIMARY" as const)
        : row.origin === "APPLICATION"
          ? ("CHANNEL" as const)
          : ("ADDITIONAL" as const),
      receivedAt: row.last_seen_at ?? row.first_seen_at,
      origin: row.origin,
    })),
    ...receipts.map((receipt) => ({
      label: providerLabel(receipt.provider) ?? "Provider touchpoint",
      detail: receipt.form_or_campaign,
      relation: receipt.relation,
      receivedAt: receipt.received_at,
      origin: "INTEGRATION",
    })),
  ].sort((a, b) => {
    const aTime = a.receivedAt ? new Date(a.receivedAt).getTime() : 0;
    const bTime = b.receivedAt ? new Date(b.receivedAt).getTime() : 0;
    return aTime - bTime;
  });

  // Latest Source = most recent acquisition touchpoint; never application channel.
  const latest =
    [...subsequentTouchpoints]
      .reverse()
      .find((item) => item.relation !== "CHANNEL") ??
    ({
      label: primary,
      detail: lead.external_form_or_campaign ?? null,
      relation: "PRIMARY" as const,
      receivedAt: primaryAttr?.first_seen_at ?? null,
    } satisfies SourceAttributionTouchpoint);

  const channelTouch =
    [...subsequentTouchpoints].reverse().find((item) => item.relation === "CHANNEL") ??
    null;

  const closingLabel =
    input.closingSourceLabel ??
    (lead.closing_source_id
      ? attributions.find((row) => row.source_id === lead.closing_source_id)?.source_name ??
        null
      : null);

  return {
    leadId: lead.id,
    leadNumber: lead.lead_number,
    primarySourceLabel: primary,
    primaryFirstSeenAt: primaryAttr?.first_seen_at ?? null,
    // Kept for backward-compatible panel consumers; equals primary, NOT closing.
    enrollmentAttributionLabel: primary,
    latestTouchpointLabel: latest.label,
    latestTouchpointDetail: latest.detail,
    additionalSourceLabels,
    subsequentTouchpoints,
    hasLinkedLead: true,
    closingSourceLabel: closingLabel,
    closingSourceSetAt: lead.closing_source_set_at ?? null,
    closingSourceNote: lead.closing_source_note ?? null,
    applicationChannelLabel: input.applicationChannelLabel ?? channelTouch?.label ?? null,
    touchpointCount: Math.max(attributions.length, subsequentTouchpoints.length),
  };
}
