import type { AdmissionLeadListItem } from "@/types/admissions";
import { admissionLeadSourceLabel } from "@/types/admissions";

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

/**
 * Single Source badge for Lead Desk list/cards.
 * Website + ISSM Website collapses to one label; other/manual paths show Manual Entry.
 */
export function leadListSourceName(
  lead: Pick<
    AdmissionLeadListItem,
    "source" | "source_vendor_label" | "creation_method_label" | "creation_method_code"
  >,
): string {
  const code = (lead.creation_method_code ?? "").trim().toUpperCase();
  const method = (lead.creation_method_label ?? "").trim();
  const vendor = (lead.source_vendor_label ?? "").trim();
  const sourceCode = (lead.source ?? "").trim().toUpperCase();
  const catalogue = admissionLeadSourceLabel(lead.source);
  const blob = `${vendor} ${method} ${catalogue} ${sourceCode}`.toLowerCase();

  if (code === "WEBSITE" || sourceCode === "WEBSITE" || blob.includes("website")) {
    if (method.toLowerCase().includes("issm") || vendor.toLowerCase().includes("issm")) {
      return "ISSM Website";
    }
    return method || vendor || "Website";
  }

  if (code && code !== "MANUAL_ENTRY" && code !== "UNKNOWN" && method) {
    return method;
  }

  if (vendor && vendor !== catalogue && !/^other$/i.test(vendor) && vendor !== "—") {
    return vendor;
  }

  return "Manual Entry";
}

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
