/**
 * Integration Hub provider registry (UI + availability).
 * Implemented providers map to admission_integrations rows.
 * Catalog entries marked comingSoon / available do not fake Connected state.
 */

export const INTEGRATION_HUB_CATEGORIES = [
  "ALL",
  "LEAD_PORTALS",
  "ADVERTISING",
  "COMMUNICATION",
  "PRODUCTIVITY",
  "TELEPHONY",
  "PAYMENTS",
  "DEVELOPER",
] as const;

export type IntegrationHubCategory = (typeof INTEGRATION_HUB_CATEGORIES)[number];

export const INTEGRATION_HUB_CATEGORY_LABELS: Record<IntegrationHubCategory, string> = {
  ALL: "All",
  LEAD_PORTALS: "Lead Portals",
  ADVERTISING: "Advertising",
  COMMUNICATION: "Communication",
  PRODUCTIVITY: "Productivity",
  TELEPHONY: "Telephony",
  PAYMENTS: "Payments",
  DEVELOPER: "Developer",
};

export const INTEGRATION_HUB_STATUS_FILTERS = [
  "ALL",
  "CONNECTED",
  "AVAILABLE",
  "NEEDS_ATTENTION",
  "DISABLED",
  "COMING_SOON",
] as const;

export type IntegrationHubStatusFilter = (typeof INTEGRATION_HUB_STATUS_FILTERS)[number];

export const INTEGRATION_HUB_STATUS_FILTER_LABELS: Record<IntegrationHubStatusFilter, string> = {
  ALL: "All",
  CONNECTED: "Connected",
  AVAILABLE: "Available",
  NEEDS_ATTENTION: "Needs Attention",
  DISABLED: "Disabled",
  COMING_SOON: "Coming Soon",
};

export const INTEGRATION_HUB_CARD_STATUSES = [
  "CONNECTED",
  "NOT_CONNECTED",
  "SETUP_REQUIRED",
  "NEEDS_ATTENTION",
  "ERROR",
  "DISABLED",
  "COMING_SOON",
] as const;

export type IntegrationHubCardStatus = (typeof INTEGRATION_HUB_CARD_STATUSES)[number];

export const INTEGRATION_HUB_CARD_STATUS_LABELS: Record<IntegrationHubCardStatus, string> = {
  CONNECTED: "Connected",
  NOT_CONNECTED: "Not Connected",
  SETUP_REQUIRED: "Provider Setup Required",
  NEEDS_ATTENTION: "Needs Attention",
  ERROR: "Needs Attention",
  DISABLED: "Disabled",
  COMING_SOON: "Coming Soon",
};

export type IntegrationHubTransport =
  | "API_PUSH"
  | "API_PULL"
  | "WEBHOOK"
  | "OAUTH"
  | "API_KEY"
  | "EMAIL_PARSER"
  | "SFTP"
  | "CSV_IMPORT";

export type IntegrationHubProviderKey =
  | "META_LEAD_ADS"
  | "GOOGLE_ADS_LEAD_FORMS"
  | "GOOGLE_SHEETS"
  | "WEBSITE_API"
  | "SHIKSHA"
  | "COLLEGEDUNIA"
  | "CAREERS360"
  | "COLLEGEDEKHO"
  | "GETMYUNI"
  | "OTHER_LEAD_SOURCE"
  | "WHATSAPP_BUSINESS"
  | "GMAIL"
  | "OUTLOOK"
  | "TELEPHONY"
  | "PAYMENTS";

export type IntegrationHubProviderDefinition = {
  key: IntegrationHubProviderKey;
  name: string;
  category: Exclude<IntegrationHubCategory, "ALL">;
  description: string;
  dbProvider: string | null;
  implemented: boolean;
  comingSoon: boolean;
  /**
   * When false, live provider connectivity is not available (e.g. mock/test-only portals).
   * Hub cards must never show Connected for these providers.
   */
  liveAvailable?: boolean;
  /** Shown on the normal ISSM college Integration Hub. Hidden entries stay in the catalog. */
  collegeVisible: boolean;
  /** Official provider API or webhook contract is not available. Never show as Connected. */
  providerContractRequired?: boolean;
  transports: IntegrationHubTransport[];
  tabs: readonly string[];
  icon: "meta" | "google" | "sheets" | "api" | "portal" | "other" | "whatsapp" | "mail" | "phone" | "pay";
};

export const INTEGRATION_HUB_PROVIDERS: readonly IntegrationHubProviderDefinition[] = [
  {
    key: "META_LEAD_ADS",
    name: "Meta Lead Ads",
    category: "ADVERTISING",
    description: "Capture Facebook and Instagram lead enquiries automatically.",
    dbProvider: "META_LEAD_ADS",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    transports: ["WEBHOOK", "OAUTH"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "lead-rules",
      "submissions",
      "sync-history",
      "errors",
      "settings",
    ],
    icon: "meta",
  },
  {
    key: "GOOGLE_ADS_LEAD_FORMS",
    name: "Google Ads Lead Forms",
    category: "ADVERTISING",
    description: "Receive Google Ads lead form submissions into ISSM.",
    dbProvider: "GOOGLE_ADS_LEAD_FORMS",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    transports: ["WEBHOOK", "API_KEY"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "submissions",
      "sync-history",
      "errors",
      "settings",
    ],
    icon: "google",
  },
  {
    key: "GOOGLE_SHEETS",
    name: "Google Sheets",
    category: "PRODUCTIVITY",
    description: "Import enquiry rows from a Google spreadsheet you authorize.",
    dbProvider: "GOOGLE_SHEETS",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    transports: ["API_PULL", "OAUTH"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "submissions",
      "sync-history",
      "errors",
      "settings",
    ],
    icon: "sheets",
  },
  {
    key: "WEBSITE_API",
    name: "Website / API",
    category: "DEVELOPER",
    description: "Accept enquiry posts from your college website.",
    dbProvider: "WEBSITE_API",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    transports: ["API_PUSH", "API_KEY"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "lead-rules",
      "submissions",
      "acknowledgements",
      "errors",
      "settings",
    ],
    icon: "api",
  },
  {
    key: "SHIKSHA",
    name: "Shiksha",
    category: "LEAD_PORTALS",
    description:
      "Shiksha partner lead API (proposed contract). Configure key and mappings in QA; keep disabled until partner confirmation and tests pass.",
    dbProvider: "SHIKSHA",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    // Never surface as live Connected until partner contract is confirmed in production.
    liveAvailable: false,
    providerContractRequired: false,
    transports: ["API_PUSH", "WEBHOOK"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "submissions",
      "acknowledgements",
      "errors",
      "settings",
    ],
    icon: "portal",
  },
  {
    key: "COLLEGEDUNIA",
    name: "Collegedunia",
    category: "LEAD_PORTALS",
    description:
      "Collegedunia partner lead API (proposed contract). Configure key and mappings in QA; keep disabled until partner confirmation and tests pass.",
    dbProvider: "COLLEGEDUNIA",
    implemented: true,
    comingSoon: false,
    collegeVisible: true,
    // Never surface as live Connected until partner contract is confirmed in production.
    liveAvailable: false,
    providerContractRequired: false,
    transports: ["API_PUSH", "WEBHOOK"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "submissions",
      "acknowledgements",
      "errors",
      "settings",
    ],
    icon: "portal",
  },
  {
    key: "CAREERS360",
    name: "Careers360",
    category: "LEAD_PORTALS",
    description: "Ingest Careers360 admission enquiries with vendor receipts.",
    dbProvider: "CAREERS360",
    implemented: false,
    comingSoon: false,
    collegeVisible: false,
    transports: ["API_PUSH", "WEBHOOK"],
    tabs: ["overview", "connections", "submissions", "acknowledgements", "settings"],
    icon: "portal",
  },
  {
    key: "COLLEGEDEKHO",
    name: "CollegeDekho",
    category: "LEAD_PORTALS",
    description: "Receive CollegeDekho leads once the connector is activated.",
    dbProvider: "COLLEGEDEKHO",
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["API_PUSH"],
    tabs: ["overview", "settings"],
    icon: "portal",
  },
  {
    key: "GETMYUNI",
    name: "GetMyUni",
    category: "LEAD_PORTALS",
    description: "Connect GetMyUni lead submissions when available.",
    dbProvider: "GETMYUNI",
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["API_PUSH"],
    tabs: ["overview", "settings"],
    icon: "portal",
  },
  {
    key: "OTHER_LEAD_SOURCE",
    name: "Other Lead Source",
    category: "LEAD_PORTALS",
    description: "Connect an education portal, agency or lead provider not listed in ISSM.",
    dbProvider: "OTHER_LEAD_SOURCE",
    implemented: false,
    comingSoon: false,
    collegeVisible: false,
    transports: ["API_PUSH", "WEBHOOK", "EMAIL_PARSER", "CSV_IMPORT", "SFTP"],
    tabs: [
      "overview",
      "connections",
      "field-mapping",
      "programme-mapping",
      "submissions",
      "acknowledgements",
      "settings",
    ],
    icon: "other",
  },
  {
    key: "WHATSAPP_BUSINESS",
    name: "WhatsApp Business",
    category: "COMMUNICATION",
    description: "Inbound WhatsApp enquiries (planned). Outbound channels live under Automation.",
    dbProvider: null,
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["WEBHOOK", "API_KEY"],
    tabs: ["overview"],
    icon: "whatsapp",
  },
  {
    key: "GMAIL",
    name: "Gmail",
    category: "COMMUNICATION",
    description: "Parse admission enquiry emails from Gmail (planned).",
    dbProvider: null,
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["OAUTH", "EMAIL_PARSER"],
    tabs: ["overview"],
    icon: "mail",
  },
  {
    key: "OUTLOOK",
    name: "Outlook",
    category: "COMMUNICATION",
    description: "Parse admission enquiry emails from Outlook (planned).",
    dbProvider: null,
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["OAUTH", "EMAIL_PARSER"],
    tabs: ["overview"],
    icon: "mail",
  },
  {
    key: "TELEPHONY",
    name: "Telephony",
    category: "TELEPHONY",
    description: "Call tracking and missed-call lead capture (planned).",
    dbProvider: null,
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["WEBHOOK", "API_KEY"],
    tabs: ["overview"],
    icon: "phone",
  },
  {
    key: "PAYMENTS",
    name: "Payments",
    category: "PAYMENTS",
    description: "Application fee and offer payment connectors (planned).",
    dbProvider: null,
    implemented: false,
    comingSoon: true,
    collegeVisible: false,
    transports: ["WEBHOOK", "API_KEY"],
    tabs: ["overview"],
    icon: "pay",
  },
] as const;

export const COLLEGE_INTEGRATION_HUB_PROVIDERS = INTEGRATION_HUB_PROVIDERS.filter(
  (provider) => provider.collegeVisible,
);

export function getIntegrationHubProvider(
  key: string,
): IntegrationHubProviderDefinition | undefined {
  return INTEGRATION_HUB_PROVIDERS.find((p) => p.key === key || p.dbProvider === key);
}

export function resolveHubProviderKeyFromDb(provider: string): IntegrationHubProviderKey | null {
  const match = INTEGRATION_HUB_PROVIDERS.find((p) => p.dbProvider === provider);
  return match?.key ?? null;
}

export const VENDOR_RECEIPT_PUBLIC_STATUSES = [
  "NEW_LEAD_CREATED",
  "MATCHED_EXISTING",
  "NEEDS_REVIEW",
  "REJECTED_INVALID",
  "FAILED",
  "RECEIVED",
  "PROCESSING",
] as const;

export type VendorReceiptPublicStatus = (typeof VENDOR_RECEIPT_PUBLIC_STATUSES)[number];

export function mapIntakeResultToPublicStatus(result: string): VendorReceiptPublicStatus {
  switch (result) {
    case "CREATED":
    case "SUCCESS_BATCH":
      return "NEW_LEAD_CREATED";
    case "DUPLICATE":
      return "MATCHED_EXISTING";
    case "AMBIGUOUS_DUPLICATE":
      return "NEEDS_REVIEW";
    case "INVALID":
      return "REJECTED_INVALID";
    case "RECEIVED":
      return "RECEIVED";
    case "PROCESSING":
      return "PROCESSING";
    default:
      return "FAILED";
  }
}

export function publicAcknowledgementMessage(status: VendorReceiptPublicStatus): string {
  switch (status) {
    case "NEW_LEAD_CREATED":
      return "Submission processed successfully.";
    case "MATCHED_EXISTING":
      return "Submission processed successfully. The enquiry matched an existing institution record and your attribution has been recorded.";
    case "NEEDS_REVIEW":
      return "Submission received and is awaiting review.";
    case "REJECTED_INVALID":
      return "Submission could not be processed because required information is invalid.";
    case "RECEIVED":
    case "PROCESSING":
      return "Submission received and is being processed.";
    default:
      return "Submission could not be completed. Please retry later.";
  }
}
