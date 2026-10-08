/**
 * Privacy-safe vendor acknowledgement payloads (pure).
 * Never expose counsellor, internal journey, other vendors, or CRM identifiers.
 */

import {
  mapIntakeResultToPublicStatus,
  publicAcknowledgementMessage,
  type VendorReceiptPublicStatus,
} from "@/lib/admissions/integration-hub-catalog";

export type VendorMachineAck = {
  success: boolean;
  receipt_id: string;
  status: VendorReceiptPublicStatus;
  message: string;
  received_at?: string;
};

export function buildVendorMachineAcknowledgement(input: {
  receiptCode: string | null | undefined;
  intakeEventId: string | null | undefined;
  result: string;
  receivedAt?: string | null;
}): VendorMachineAck {
  const status = mapIntakeResultToPublicStatus(input.result);
  const success =
    status === "NEW_LEAD_CREATED" ||
    status === "MATCHED_EXISTING" ||
    status === "NEEDS_REVIEW" ||
    status === "RECEIVED" ||
    status === "PROCESSING";

  return {
    success,
    receipt_id: input.receiptCode || input.intakeEventId || "PENDING",
    status,
    message: publicAcknowledgementMessage(status),
    ...(input.receivedAt ? { received_at: input.receivedAt } : {}),
  };
}

function resultLineForEmail(status: VendorReceiptPublicStatus): string {
  switch (status) {
    case "NEW_LEAD_CREATED":
      return "New enquiry successfully recorded.";
    case "MATCHED_EXISTING":
      return "Submission processed successfully. The enquiry matched an existing institution record and your attribution has been recorded.";
    case "NEEDS_REVIEW":
      return "Submission received successfully and is currently under review.";
    case "REJECTED_INVALID":
      return "Submission could not be processed because required information was invalid.";
    default:
      return "Submission could not be completed. Please retry later.";
  }
}

export function buildVendorAcknowledgementEmail(input: {
  vendorName: string;
  receiptCode: string;
  receivedAt: string;
  programmeLabel?: string | null;
  result: string;
  institutionName?: string | null;
  safeReason?: string | null;
}): { subject: string; text: string } {
  const status = mapIntakeResultToPublicStatus(input.result);
  const fromLabel = input.institutionName?.trim()
    ? `${input.institutionName.trim()} Admissions`
    : "Admissions";
  const programme = input.programmeLabel?.trim() || "—";
  const subject = `Lead Submission Acknowledgement – ${input.receiptCode}`;
  const lines = [
    `Hello ${input.vendorName},`,
    "",
    "Thank you for submitting the admission enquiry.",
    "",
    `Receipt ID:`,
    input.receiptCode,
    "",
    `Received:`,
    input.receivedAt,
    "",
    `Programme:`,
    programme,
    "",
    `Result:`,
    resultLineForEmail(status),
  ];
  if (status === "REJECTED_INVALID" && input.safeReason?.trim()) {
    lines.push("", `Reason:`, input.safeReason.trim());
  }
  if (status === "NEW_LEAD_CREATED" || status === "MATCHED_EXISTING") {
    lines.push("", "Your submission has been processed successfully.");
  }
  lines.push("", "Regards,", fromLabel);
  return { subject, text: lines.join("\n") };
}

export function shouldQueueIndividualVendorEmail(settings: {
  enabled: boolean;
  emailEnabled?: boolean;
  individualEmail: boolean;
  notifyNewLead: boolean;
  notifyMatched: boolean;
  notifyReview: boolean;
  notifyRejected: boolean;
  result: string;
  /** When true, this submission belongs to a bulk batch — individual emails default off. */
  isBatchMember?: boolean;
}): boolean {
  if (!settings.enabled) return false;
  if (settings.emailEnabled === false) return false;
  if (!settings.individualEmail) return false;
  if (settings.isBatchMember) return false;
  const status = mapIntakeResultToPublicStatus(settings.result);
  if (status === "NEW_LEAD_CREATED") return settings.notifyNewLead;
  if (status === "MATCHED_EXISTING") return settings.notifyMatched;
  if (status === "NEEDS_REVIEW") return settings.notifyReview;
  if (status === "REJECTED_INVALID") return settings.notifyRejected;
  return false;
}

export function shouldSendBatchSummaryEmail(settings: {
  enabled: boolean;
  emailEnabled?: boolean;
  batchSummary: boolean;
}): boolean {
  if (!settings.enabled) return false;
  if (settings.emailEnabled === false) return false;
  return settings.batchSummary;
}

/** Safe public reasons only — never leak internal match details. */
export function safeVendorRejectionReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  const upper = reason.toUpperCase();
  if (upper.includes("MISSING_NAME") || upper.includes("NAME")) return "Name is required.";
  if (upper.includes("INVALID_MOBILE") || upper.includes("MOBILE")) return "Mobile number is invalid.";
  if (upper.includes("INVALID_EMAIL") || upper.includes("EMAIL")) return "Email address is invalid.";
  if (upper.includes("UNKNOWN_PROGRAMME") || upper.includes("PROGRAMME")) {
    return "Programme could not be resolved.";
  }
  if (upper.includes("UNKNOWN_OFFERING")) return "Programme offering could not be resolved.";
  if (upper.includes("INVALID_SOURCE")) return "Source information is invalid.";
  return "Required information was invalid.";
}

export type VendorAckSettings = {
  enabled: boolean;
  emailEnabled: boolean;
  machineEnabled: boolean;
  toEmails: string[];
  ccEmails: string[];
  notifyNewLead: boolean;
  notifyMatched: boolean;
  notifyReview: boolean;
  notifyRejected: boolean;
  notifyBatchCompleted: boolean;
  individualEmail: boolean;
  batchSummary: boolean;
};

export const DEFAULT_VENDOR_ACK_SETTINGS: VendorAckSettings = {
  enabled: false,
  emailEnabled: true,
  machineEnabled: true,
  toEmails: [],
  ccEmails: [],
  notifyNewLead: true,
  notifyMatched: true,
  notifyReview: true,
  notifyRejected: true,
  notifyBatchCompleted: true,
  individualEmail: false,
  batchSummary: true,
};

function bool(raw: Record<string, unknown>, camel: string, snake: string, fallback: boolean) {
  if (raw[camel] === true || raw[snake] === true) return true;
  if (raw[camel] === false || raw[snake] === false) return false;
  return fallback;
}

export function parseVendorAckSettings(
  config: Record<string, unknown> | null | undefined,
): VendorAckSettings {
  const raw = (config?.acknowledgement ?? config?.vendor_acknowledgement) as
    | Record<string, unknown>
    | undefined;
  if (!raw || typeof raw !== "object") return { ...DEFAULT_VENDOR_ACK_SETTINGS };

  const toEmails = Array.isArray(raw.toEmails)
    ? raw.toEmails.map(String).filter(Boolean)
    : Array.isArray(raw.to_emails)
      ? raw.to_emails.map(String).filter(Boolean)
      : typeof raw.recipient_email === "string" && raw.recipient_email.trim()
        ? [raw.recipient_email.trim()]
        : [];
  const ccEmails = Array.isArray(raw.ccEmails)
    ? raw.ccEmails.map(String).filter(Boolean)
    : Array.isArray(raw.cc_emails)
      ? raw.cc_emails.map(String).filter(Boolean)
      : Array.isArray(raw.cc)
        ? raw.cc.map(String).filter(Boolean)
        : [];

  return {
    enabled: raw.enabled === true,
    emailEnabled: bool(raw, "emailEnabled", "email_enabled", true),
    machineEnabled: bool(raw, "machineEnabled", "machine_enabled", true),
    toEmails,
    ccEmails,
    notifyNewLead: bool(raw, "notifyNewLead", "notify_new", true),
    notifyMatched: bool(raw, "notifyMatched", "notify_existing", true),
    notifyReview: bool(raw, "notifyReview", "notify_review", true),
    notifyRejected: bool(raw, "notifyRejected", "notify_rejected", true),
    notifyBatchCompleted: bool(raw, "notifyBatchCompleted", "notify_batch_completed", true),
    individualEmail: bool(raw, "individualEmail", "individual_email", false),
    batchSummary: bool(raw, "batchSummary", "batch_summary_enabled", true),
  };
}

/** Portal / vendor providers that participate in vendor acknowledgement by default. */
export const VENDOR_ACK_ELIGIBLE_PROVIDERS = [
  "SHIKSHA",
  "COLLEGEDUNIA",
  "CAREERS360",
  "COLLEGEDEKHO",
  "GETMYUNI",
  "OTHER_LEAD_SOURCE",
  "WEBSITE_API",
] as const;

export function isVendorAckEligibleProvider(provider: string): boolean {
  return (VENDOR_ACK_ELIGIBLE_PROVIDERS as readonly string[]).includes(provider);
}
