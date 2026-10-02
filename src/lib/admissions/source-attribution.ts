import {
  ADMISSION_LEAD_SOURCE_LABELS,
  type AdmissionLeadListItem,
  type AdmissionLeadSource,
} from "@/types/admissions";

export type SourceAttributionTouchpoint = {
  label: string;
  detail: string | null;
  relation: "CREATED" | "DUPLICATE" | "PRIMARY";
  receivedAt: string | null;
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
  enrollmentAttributionLabel: string | null;
  latestTouchpointLabel: string | null;
  latestTouchpointDetail: string | null;
  subsequentTouchpoints: SourceAttributionTouchpoint[];
  hasLinkedLead: boolean;
};

function sourceLabel(source: AdmissionLeadSource | null | undefined): string | null {
  if (!source) return null;
  return ADMISSION_LEAD_SOURCE_LABELS[source] ?? source;
}

function providerLabel(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return provider.replaceAll("_", " ");
}

/**
 * Maps existing lead + intake-receipt data into the Source Attribution view.
 * Does not invent attribution rules — Primary Source is admission_leads.source;
 * subsequent touchpoints are provider intake receipts already stored for the lead.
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
  intakeReceipts?: SourceAttributionReceiptInput[];
}): SourceAttributionView {
  const lead = input.lead;
  const receipts = input.intakeReceipts ?? [];

  if (!lead) {
    return {
      leadId: null,
      leadNumber: null,
      primarySourceLabel: null,
      enrollmentAttributionLabel: null,
      latestTouchpointLabel: null,
      latestTouchpointDetail: null,
      subsequentTouchpoints: [],
      hasLinkedLead: false,
    };
  }

  const primary = sourceLabel(lead.source);
  const subsequentTouchpoints: SourceAttributionTouchpoint[] = receipts.map((receipt) => ({
    label: providerLabel(receipt.provider) ?? "Provider touchpoint",
    detail: receipt.form_or_campaign,
    relation: receipt.relation,
    receivedAt: receipt.received_at,
  }));

  const latestReceipt = subsequentTouchpoints[0] ?? null;
  const external = providerLabel(lead.external_provider ?? null);

  let latestTouchpointLabel: string | null = null;
  let latestTouchpointDetail: string | null = null;
  if (latestReceipt) {
    latestTouchpointLabel = latestReceipt.label;
    latestTouchpointDetail = latestReceipt.detail;
  } else if (external && external.toLowerCase() !== (primary ?? "").toLowerCase()) {
    latestTouchpointLabel = external;
    latestTouchpointDetail = lead.external_form_or_campaign ?? null;
  } else if (primary) {
    latestTouchpointLabel = primary;
    latestTouchpointDetail = lead.external_form_or_campaign ?? null;
  }

  return {
    leadId: lead.id,
    leadNumber: lead.lead_number,
    primarySourceLabel: primary,
    // Enrollment attribution in this product is the lead's primary source carried through conversion.
    enrollmentAttributionLabel: primary,
    latestTouchpointLabel,
    latestTouchpointDetail,
    subsequentTouchpoints,
    hasLinkedLead: true,
  };
}
