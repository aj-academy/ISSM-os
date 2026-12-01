/**
 * Lead contribution attribution display helpers.
 * Separates original contributor / vendor / creation method from counsellor ownership.
 * Pure functions — no DB access.
 */

export const LEAD_CREATION_METHOD_CODES = [
  "MANUAL_ENTRY",
  "EXCEL_IMPORT",
  "CSV_IMPORT",
  "BULK_IMPORT",
  "COLLEGEDUNIA",
  "SHIKSHA",
  "WEBSITE",
  "META_ADS",
  "GOOGLE_ADS",
  "VENDOR_PORTAL",
  "REGISTERED_VENDOR",
  "SYSTEM",
  "INTEGRATION",
  "UNKNOWN",
] as const;

export type LeadCreationMethodCode = (typeof LEAD_CREATION_METHOD_CODES)[number];

export const LEAD_CREATION_METHOD_LABELS: Record<LeadCreationMethodCode, string> = {
  MANUAL_ENTRY: "Manual Entry",
  EXCEL_IMPORT: "Excel Import",
  CSV_IMPORT: "CSV Import",
  BULK_IMPORT: "Bulk Import",
  COLLEGEDUNIA: "Collegedunia",
  SHIKSHA: "Shiksha",
  WEBSITE: "ISSM Website",
  META_ADS: "Meta Ads",
  GOOGLE_ADS: "Google Ads",
  VENDOR_PORTAL: "Registered Vendor",
  REGISTERED_VENDOR: "Registered Vendor",
  SYSTEM: "System Generated",
  INTEGRATION: "Integration",
  UNKNOWN: "Unknown Source",
};

export const HISTORICAL_UNKNOWN_CONTRIBUTOR = "Unknown – Historical Lead";

function titleCaseProvider(provider: string): string {
  return provider
    .trim()
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function filenameSuggestsExcel(name: string | null | undefined): boolean {
  if (!name) return false;
  return /\.(xlsx|xls|xlsm)$/i.test(name.trim());
}

function filenameSuggestsCsv(name: string | null | undefined): boolean {
  if (!name) return false;
  return /\.csv$/i.test(name.trim());
}

/** Maps external_provider / form campaign / source category into a stable creation-method code. */
export function resolveLeadCreationMethodCode(input: {
  externalProvider?: string | null;
  externalFormOrCampaign?: string | null;
  primarySourceCategory?: string | null;
  primarySourceCode?: string | null;
  source?: string | null;
  hasCreatedBy?: boolean;
}): LeadCreationMethodCode {
  const provider = (input.externalProvider ?? "").trim().toUpperCase();
  const form = input.externalFormOrCampaign ?? "";
  const sourceCode = (input.primarySourceCode ?? input.source ?? "").trim().toUpperCase();
  const category = (input.primarySourceCategory ?? "").trim().toUpperCase();

  if (form === "STAFF_MANUAL" || (!provider && input.hasCreatedBy && !form)) {
    return "MANUAL_ENTRY";
  }

  if (provider === "MANUAL_IMPORT") {
    if (filenameSuggestsExcel(form)) return "EXCEL_IMPORT";
    if (filenameSuggestsCsv(form)) return "CSV_IMPORT";
    return "BULK_IMPORT";
  }

  if (provider === "WEBSITE_API" || provider === "WEBSITE" || sourceCode === "WEBSITE") {
    return "WEBSITE";
  }
  if (provider === "COLLEGEDUNIA" || sourceCode === "COLLEGEDUNIA") return "COLLEGEDUNIA";
  if (provider === "SHIKSHA" || sourceCode === "SHIKSHA") return "SHIKSHA";
  if (provider.includes("META") || sourceCode.includes("META")) return "META_ADS";
  if (provider.includes("GOOGLE") || sourceCode.includes("GOOGLE")) return "GOOGLE_ADS";
  if (provider === "VENDOR_PORTAL" || provider.startsWith("VENDOR")) return "VENDOR_PORTAL";
  if (category === "VENDOR" || category === "PARTNER") return "REGISTERED_VENDOR";
  if (provider === "SYSTEM" || provider === "INTERNAL") return "SYSTEM";
  if (provider) return "INTEGRATION";
  if (input.hasCreatedBy) return "MANUAL_ENTRY";
  return "UNKNOWN";
}

export function leadCreationMethodLabel(code: LeadCreationMethodCode): string {
  return LEAD_CREATION_METHOD_LABELS[code] ?? LEAD_CREATION_METHOD_LABELS.UNKNOWN;
}

/** Human label for integration/vendor contributor when no staff uploader exists. */
export function integrationContributorLabel(input: {
  externalProvider?: string | null;
  primarySourceName?: string | null;
  primarySourceCategory?: string | null;
  sourceLabel?: string | null;
}): string | null {
  const provider = (input.externalProvider ?? "").trim().toUpperCase();
  if (!provider || provider === "MANUAL_IMPORT") return null;
  if (provider === "WEBSITE_API" || provider === "WEBSITE") return "ISSM Website";
  if (provider === "COLLEGEDUNIA") return "Collegedunia";
  if (provider === "SHIKSHA") return "Shiksha";
  if (provider.includes("META")) return "Meta Ads";
  if (provider.includes("GOOGLE")) return "Google Ads";
  if (provider === "VENDOR_PORTAL") {
    return input.primarySourceName?.trim() || "Registered Vendor";
  }
  if (input.primarySourceCategory === "VENDOR" && input.primarySourceName?.trim()) {
    return input.primarySourceName.trim();
  }
  return titleCaseProvider(provider);
}

export type LeadContributionAttributionView = {
  addedByLabel: string;
  sourceVendorLabel: string;
  creationMethodCode: LeadCreationMethodCode;
  creationMethodLabel: string;
};

/**
 * Derives list/detail attribution labels from fields already loaded on the lead row
 * (plus optional import-uploader enrichment). Never invents staff names.
 */
export function buildLeadContributionAttribution(input: {
  createdByName?: string | null;
  uploadedByName?: string | null;
  externalProvider?: string | null;
  externalFormOrCampaign?: string | null;
  primarySourceName?: string | null;
  primarySourceCategory?: string | null;
  primarySourceCode?: string | null;
  source?: string | null;
  sourceLabel?: string | null;
  createdBy?: string | null;
}): LeadContributionAttributionView {
  const creationMethodCode = resolveLeadCreationMethodCode({
    externalProvider: input.externalProvider,
    externalFormOrCampaign: input.externalFormOrCampaign,
    primarySourceCategory: input.primarySourceCategory,
    primarySourceCode: input.primarySourceCode,
    source: input.source,
    hasCreatedBy: Boolean(input.createdBy || input.createdByName),
  });

  const staffName = input.createdByName?.trim() || input.uploadedByName?.trim() || null;
  const integrationName = integrationContributorLabel({
    externalProvider: input.externalProvider,
    primarySourceName: input.primarySourceName,
    primarySourceCategory: input.primarySourceCategory,
    sourceLabel: input.sourceLabel,
  });

  let addedByLabel: string;
  if (staffName) {
    addedByLabel = staffName;
  } else if (integrationName) {
    addedByLabel = integrationName;
  } else if (creationMethodCode === "MANUAL_ENTRY") {
    addedByLabel = HISTORICAL_UNKNOWN_CONTRIBUTOR;
  } else {
    addedByLabel = HISTORICAL_UNKNOWN_CONTRIBUTOR;
  }

  const sourceVendorLabel =
    input.primarySourceName?.trim() ||
    input.sourceLabel?.trim() ||
    leadCreationMethodLabel(creationMethodCode);

  return {
    addedByLabel,
    sourceVendorLabel,
    creationMethodCode,
    creationMethodLabel: leadCreationMethodLabel(creationMethodCode),
  };
}
