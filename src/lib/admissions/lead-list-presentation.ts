import type { AdmissionLeadListItem } from "@/types/admissions";

/**
 * Compact journey label for the Leads list from fields already on the lead row.
 * Full stage stepper remains on Lead Desk / Application detail — do not invent stages here.
 */
export function leadListJourney(lead: Pick<AdmissionLeadListItem, "converted_application_id" | "status">): {
  label: string;
  href: string | null;
} {
  if (lead.converted_application_id) {
    return {
      label: lead.status === "CONVERTED" ? "Application" : "Started",
      href: `/admissions/applications/${lead.converted_application_id}`,
    };
  }
  return { label: "Not Applied", href: null };
}

export type LeadListSourceExtras = {
  additionalCount: number;
  additionalLabels: string[];
};

export function formatLeadListSource(
  primaryLabel: string,
  extras?: LeadListSourceExtras | null,
): { primary: string; badge: string | null; title: string } {
  const additional = extras?.additionalLabels ?? [];
  const count = extras?.additionalCount ?? additional.length;
  if (count <= 0) {
    return { primary: primaryLabel, badge: null, title: primaryLabel };
  }
  return {
    primary: primaryLabel,
    badge: `+${count}`,
    title: `Also received from: ${additional.join(", ") || `${count} other source(s)`}`,
  };
}
