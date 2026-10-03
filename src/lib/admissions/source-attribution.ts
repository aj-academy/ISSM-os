import type { AdmissionLeadSourceAttributionView } from "@/lib/admissions/lead-source-catalogue";
import {
  admissionLeadSourceLabel,
  type AdmissionLeadListItem,
} from "@/types/admissions";

export type SourceAttributionTouchpoint = {
  label: string;
  detail: string | null;
  relation: "CREATED" | "DUPLICATE" | "PRIMARY" | "ADDITIONAL" | "CHANNEL";
  receivedAt: string | null;
  origin?: string | null;
};

export type SourceAttributionReceiptInput = {
  provider: string;
  form_or_campaign: string | null;
  received_at: string;
  relation: "CREATED" | "DUPLICATE";
};

export type SourceAttributionView = {
  leadId: string | null;
  leadNumber: string | null;
  primarySourceLabel: string | null;
  primaryFirstSeenAt: string | null;
  enrollmentAttributionLabel: string | null;
  latestTouchpointLabel: string | null;
  latestTouchpointDetail: string | null;
  additionalSourceLabels: string[];
  subsequentTouchpoints: SourceAttributionTouchpoint[];
  hasLinkedLead: boolean;
};

function providerLabel(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return provider.replaceAll("_", " ");
}

/**
 * Maps lead + catalogue attributions (+ optional intake receipts) into Source Attribution view.
 * Primary acquisition stays first-valid; application channel / later vendors are history only.
 */
export function buildSourceAttributionView(input: {
  lead: Pick<
    AdmissionLeadListItem,
    | "id"
    | "lead_number"
    | "source"
    | "external_provider"
    | "external_form_or_campaign"
    | "converted_application_id"
  > | null;
  attributions?: AdmissionLeadSourceAttributionView[];
  intakeReceipts?: SourceAttributionReceiptInput[];
}): SourceAttributionView {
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
      relation: row.is_primary
        ? ("PRIMARY" as const)
        : row.origin === "APPLICATION"
          ? ("CHANNEL" as const)
          : ("ADDITIONAL" as const),
      receivedAt: row.first_seen_at,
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

  const latestNonPrimary =
    [...subsequentTouchpoints]
      .reverse()
      .find((item) => item.relation !== "PRIMARY" && item.relation !== "CHANNEL") ?? null;

  return {
    leadId: lead.id,
    leadNumber: lead.lead_number,
    primarySourceLabel: primary,
    primaryFirstSeenAt: primaryAttr?.first_seen_at ?? null,
    enrollmentAttributionLabel: primary,
    latestTouchpointLabel: latestNonPrimary?.label ?? primary,
    latestTouchpointDetail: latestNonPrimary?.detail ?? lead.external_form_or_campaign ?? null,
    additionalSourceLabels,
    subsequentTouchpoints,
    hasLinkedLead: true,
  };
}
