/**
 * Source dimension helpers for Lead 360.
 *
 * FIRST / PRIMARY ACQUISITION — first valid source until manually changed.
 * Duplicate re-adds with another source append Secondary / Tertiary (never replace).
 * Manual Lead Desk change updates Primary and records who / when.
 * CLOSING / CONVERSION SOURCE — authorised confirmation; independent of latest.
 * APPLICATION CHANNEL — where the application was submitted (not acquisition).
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

export type SourceRankLabel = "Primary" | "Secondary" | "Tertiary" | string;

export type SourceRankEntry = {
  rank: number;
  rankLabel: SourceRankLabel;
  sourceId: string | null;
  label: string;
  addedAt: string | null;
  addedBy: string | null;
  origin: string | null;
  isPrimary: boolean;
};

export type SourcePrimaryChangeEntry = {
  id: string;
  fromLabel: string | null;
  toLabel: string | null;
  reason: string;
  changedBy: string | null;
  changedAt: string;
};

export type SourceIntelligenceView = SourceAttributionView & {
  closingSourceLabel: string | null;
  closingSourceSetAt: string | null;
  closingSourceNote: string | null;
  applicationChannelLabel: string | null;
  touchpointCount: number;
  /** Current primary first, then other acquisition sources as Secondary / Tertiary / … */
  rankedSources: SourceRankEntry[];
  /** Manual primary changes from Lead Desk (who + when). */
  primaryChanges: SourcePrimaryChangeEntry[];
};

function providerLabel(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return provider.replaceAll("_", " ");
}

function sourceRankLabel(rank: number): SourceRankLabel {
  if (rank === 1) return "Primary";
  if (rank === 2) return "Secondary";
  if (rank === 3) return "Tertiary";
  if (rank === 4) return "Quaternary";
  return `Rank ${rank}`;
}

function attributionLabel(row: AdmissionLeadSourceAttributionView): string {
  return (
    row.source_name ??
    (row.source_code ? admissionLeadSourceLabel(row.source_code) : null) ??
    "Source"
  );
}

/**
 * Primary = current is_primary (first add, or latest manual Lead Desk change).
 * Other acquisition sources (excluding APPLICATION) → Secondary / Tertiary by first_seen.
 */
export function buildRankedSources(
  attributions: AdmissionLeadSourceAttributionView[],
  fallback?: {
    label: string | null;
    addedAt?: string | null;
    addedBy?: string | null;
    sourceId?: string | null;
  },
): SourceRankEntry[] {
  const acquisition = attributions.filter((row) => row.origin !== "APPLICATION");
  const primary =
    acquisition.find((row) => row.is_primary) ??
    attributions.find((row) => row.is_primary) ??
    null;

  const others = acquisition
    .filter((row) => !primary || row.id !== primary.id)
    .sort((a, b) => {
      const aTime = new Date(a.first_seen_at).getTime();
      const bTime = new Date(b.first_seen_at).getTime();
      return aTime - bTime;
    });

  const ranked: SourceRankEntry[] = [];

  if (primary) {
    ranked.push({
      rank: 1,
      rankLabel: "Primary",
      sourceId: primary.source_id,
      label: attributionLabel(primary),
      addedAt: primary.first_seen_at,
      addedBy: primary.captured_by_name ?? null,
      origin: primary.origin,
      isPrimary: true,
    });
  } else if (fallback?.label) {
    ranked.push({
      rank: 1,
      rankLabel: "Primary",
      sourceId: fallback.sourceId ?? null,
      label: fallback.label,
      addedAt: fallback.addedAt ?? null,
      addedBy: fallback.addedBy ?? null,
      origin: null,
      isPrimary: true,
    });
  }

  others.forEach((row) => {
    const rank = ranked.length + 1;
    ranked.push({
      rank,
      rankLabel: sourceRankLabel(rank),
      sourceId: row.source_id,
      label: attributionLabel(row),
      addedAt: row.first_seen_at,
      addedBy: row.captured_by_name ?? null,
      origin: row.origin,
      isPrimary: false,
    });
  });

  return ranked;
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
  primaryChanges?: SourcePrimaryChangeEntry[];
}): SourceIntelligenceView {
  const lead = input.lead;
  const attributions = input.attributions ?? [];
  const receipts = input.intakeReceipts ?? [];
  const primaryChanges = input.primaryChanges ?? [];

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
      rankedSources: [],
      primaryChanges: [],
    };
  }

  const primaryAttr = attributions.find((row) => row.is_primary) ?? attributions[0] ?? null;
  const primary =
    primaryAttr?.source_name ??
    (primaryAttr?.source_code ? admissionLeadSourceLabel(primaryAttr.source_code) : null) ??
    admissionLeadSourceLabel(lead.source);

  const rankedSources = buildRankedSources(attributions, {
    label: primary,
    addedAt: primaryAttr?.first_seen_at ?? null,
    addedBy: primaryAttr?.captured_by_name ?? null,
    sourceId: primaryAttr?.source_id ?? null,
  });

  const additionalSourceLabels = rankedSources
    .filter((row) => !row.isPrimary)
    .map((row) => row.label)
    .filter(Boolean);

  const subsequentTouchpoints: SourceAttributionTouchpoint[] = [
    ...attributions.map((row) => ({
      label: row.source_name ?? admissionLeadSourceLabel(row.source_code ?? "Source"),
      detail: row.form_or_campaign,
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
    primarySourceLabel: rankedSources[0]?.label ?? primary,
    primaryFirstSeenAt: rankedSources[0]?.addedAt ?? primaryAttr?.first_seen_at ?? null,
    enrollmentAttributionLabel: rankedSources[0]?.label ?? primary,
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
    rankedSources,
    primaryChanges,
  };
}
