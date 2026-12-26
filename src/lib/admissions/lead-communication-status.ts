import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  type AdmissionLeadCallOutcome,
} from "@/types/admissions";

export type LeadCallVisualState =
  | "NONE"
  | "INITIATED"
  | "CONNECTED"
  | "RETRY"
  | "UNSUCCESSFUL";

export type LeadCallSummary = {
  state: LeadCallVisualState;
  outcome: AdmissionLeadCallOutcome | null;
  occurredAt: string | null;
  staffName: string | null;
};

export type LeadWhatsAppStatusCode =
  | "WHATSAPP_COMPOSED"
  | "WHATSAPP_OPENED"
  | "WHATSAPP_SENT_MANUAL"
  | "PROVIDER_SENT"
  | "PROVIDER_DELIVERED"
  | "ERROR";

export type LeadWhatsAppVisualState =
  | "NONE"
  | "PREPARED"
  | "SENT_CONFIRMED"
  | "PROVIDER_VERIFIED"
  | "ERROR";

export type LeadWhatsAppSummary = {
  state: LeadWhatsAppVisualState;
  statusCode: LeadWhatsAppStatusCode | null;
  occurredAt: string | null;
  staffName: string | null;
  messagePreview: string | null;
  recipient?: string | null;
  errorMessage?: string | null;
};

/**
 * Maps an existing call outcome to the Lead Desk Call icon visual state:
 * - Green (CONNECTED): CONNECTED, INTERESTED
 * - Orange (RETRY): NO_ANSWER, BUSY, CALLBACK_REQUESTED, FOLLOW_UP_REQUIRED, VOICEMAIL, CALL_DISCONNECTED, SWITCH_OFF
 * - Red (UNSUCCESSFUL): WRONG_NUMBER, NOT_INTERESTED
 * - Blue (INITIATED): ATTEMPTED
 */
export function callVisualStateFromOutcome(
  outcome: AdmissionLeadCallOutcome | null | undefined,
): LeadCallVisualState {
  if (!outcome) return "NONE";
  switch (outcome) {
    case "CONNECTED":
    case "INTERESTED":
      return "CONNECTED";
    case "NO_ANSWER":
    case "BUSY":
    case "CALLBACK_REQUESTED":
    case "FOLLOW_UP_REQUIRED":
    case "VOICEMAIL":
    case "CALL_DISCONNECTED":
    case "SWITCH_OFF":
      return "RETRY";
    case "WRONG_NUMBER":
    case "NOT_INTERESTED":
      return "UNSUCCESSFUL";
    case "ATTEMPTED":
      return "INITIATED";
    default:
      return "INITIATED";
  }
}

function toEpochMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Derives the latest persisted Call icon state from:
 * - latest row in `admission_lead_calls`
 * - latest `PHONE_ACTION_OPENED` row in `admission_lead_crm_events`
 *
 * When a call initiation is newer than the latest logged call outcome, the icon
 * reflects Blue ("Call initiated") until the staff saves the outcome.
 */
export function deriveLeadCallSummary(input: {
  latestCall?: {
    outcome: AdmissionLeadCallOutcome;
    called_at: string;
    staff_name: string | null;
  } | null;
  latestPhoneOpen?: {
    performed_at: string;
    performed_by_name: string | null;
  } | null;
}): LeadCallSummary {
  const call = input.latestCall ?? null;
  const open = input.latestPhoneOpen ?? null;

  if (!call && !open) {
    return { state: "NONE", outcome: null, occurredAt: null, staffName: null };
  }

  const callMs = toEpochMs(call?.called_at);
  const openMs = toEpochMs(open?.performed_at);

  if (open && (!call || openMs > callMs)) {
    return {
      state: "INITIATED",
      outcome: null,
      occurredAt: open.performed_at,
      staffName: open.performed_by_name ?? null,
    };
  }

  if (call) {
    return {
      state: callVisualStateFromOutcome(call.outcome),
      outcome: call.outcome,
      occurredAt: call.called_at,
      staffName: call.staff_name ?? null,
    };
  }

  return { state: "NONE", outcome: null, occurredAt: null, staffName: null };
}

export function normalizeWhatsAppEventStatus(
  fromValue: string | null | undefined,
): "WHATSAPP_COMPOSED" | "WHATSAPP_OPENED" | "WHATSAPP_SENT_MANUAL" {
  const normalized = String(fromValue ?? "")
    .trim()
    .toUpperCase();
  if (normalized === "WHATSAPP_COMPOSED") return "WHATSAPP_COMPOSED";
  if (normalized === "WHATSAPP_SENT_MANUAL") return "WHATSAPP_SENT_MANUAL";
  return "WHATSAPP_OPENED";
}

function previewMessage(remarks: string | null | undefined): string | null {
  const trimmed = String(remarks ?? "").trim();
  if (!trimmed) return null;
  if (trimmed === "WhatsApp deep link opened (not sent by CRM).") return null;
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
}

/**
 * Derives the latest persisted WhatsApp icon state from:
 * - latest `WHATSAPP_OPENED` row in `admission_lead_crm_events`
 * - latest official provider WhatsApp job in `admission_communication_jobs` (SENT/DELIVERED/FAILED)
 */
export function deriveLeadWhatsAppSummary(input: {
  latestEvent?: {
    from_value: string | null;
    to_value: string | null;
    remarks: string | null;
    performed_at: string;
    performed_by_name: string | null;
  } | null;
  latestProviderJob?: {
    status: string;
    sent_at: string | null;
    delivered_at: string | null;
    created_at: string;
  } | null;
}): LeadWhatsAppSummary {
  const ev = input.latestEvent ?? null;
  const job = input.latestProviderJob ?? null;

  if (!ev && !job) {
    return {
      state: "NONE",
      statusCode: null,
      occurredAt: null,
      staffName: null,
      messagePreview: null,
      recipient: null,
    };
  }

  const evMs = toEpochMs(ev?.performed_at);
  const jobTime = job?.delivered_at ?? job?.sent_at ?? job?.created_at ?? null;
  const jobMs = toEpochMs(jobTime);

  if (job && (!ev || jobMs > evMs)) {
    const jobStatus = String(job.status ?? "").toUpperCase();
    if (jobStatus === "DELIVERED") {
      return {
        state: "PROVIDER_VERIFIED",
        statusCode: "PROVIDER_DELIVERED",
        occurredAt: jobTime,
        staffName: null,
        messagePreview: null,
      };
    }
    if (jobStatus === "SENT") {
      return {
        state: "PROVIDER_VERIFIED",
        statusCode: "PROVIDER_SENT",
        occurredAt: jobTime,
        staffName: null,
        messagePreview: null,
      };
    }
    if (jobStatus === "FAILED") {
      return {
        state: "ERROR",
        statusCode: "ERROR",
        occurredAt: jobTime,
        staffName: null,
        messagePreview: null,
      };
    }
  }

  if (ev) {
    const statusCode = normalizeWhatsAppEventStatus(ev.from_value);
    return {
      state: statusCode === "WHATSAPP_SENT_MANUAL" ? "SENT_CONFIRMED" : "PREPARED",
      statusCode,
      occurredAt: ev.performed_at,
      staffName: ev.performed_by_name ?? null,
      messagePreview: previewMessage(ev.remarks),
      recipient: ev.to_value && ev.to_value.startsWith("+") ? ev.to_value : null,
    };
  }

  return {
    state: "NONE",
    statusCode: null,
    occurredAt: null,
    staffName: null,
    messagePreview: null,
    recipient: null,
  };
}

export function callIconColorClassName(state: LeadCallVisualState): string {
  switch (state) {
    case "INITIATED":
      return "text-[#2563eb] hover:bg-blue-50 hover:text-[#1d4ed8]";
    case "CONNECTED":
      return "text-[#15803d] hover:bg-green-50 hover:text-[#166534]";
    case "RETRY":
      return "text-[#d97706] hover:bg-amber-50 hover:text-[#b45309]";
    case "UNSUCCESSFUL":
      return "text-[#dc2626] hover:bg-red-50 hover:text-[#b91c1c]";
    case "NONE":
    default:
      return "text-[#64748b] hover:bg-slate-100 hover:text-[#475569]";
  }
}

export function whatsAppIconColorClassName(state: LeadWhatsAppVisualState): string {
  switch (state) {
    case "PREPARED":
      return "text-[#4ade80] hover:bg-green-50 hover:text-[#22c55e]";
    case "SENT_CONFIRMED":
    case "PROVIDER_VERIFIED":
      return "text-[#15803d] hover:bg-green-100/70 hover:text-[#166534]";
    case "ERROR":
      return "text-[#dc2626] hover:bg-red-50 hover:text-[#b91c1c]";
    case "NONE":
    default:
      return "text-[#64748b] hover:bg-slate-100 hover:text-[#475569]";
  }
}

export function formatCallTooltip(
  summary: LeadCallSummary | null | undefined,
  options?: { timeZone?: string | null; unavailable?: boolean; noPermission?: boolean },
): string {
  if (options?.noPermission) {
    return "Call unavailable — writer access required";
  }
  if (options?.unavailable) {
    return "Call unavailable — no valid mobile number";
  }
  if (!summary || summary.state === "NONE") {
    return "Call — no previous call activity";
  }
  const outcomeLabel = summary.outcome
    ? ADMISSION_LEAD_CALL_OUTCOME_LABELS[summary.outcome]
    : "Call initiated";
  const when = summary.occurredAt
    ? formatAdmissionDateTime(summary.occurredAt, options?.timeZone)
    : null;
  const parts = [
    `Last call: ${outcomeLabel}`,
    when && when !== "—" ? when : null,
    summary.staffName ? summary.staffName : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

export function whatsAppStatusLabel(statusCode: LeadWhatsAppStatusCode | null | undefined): string {
  switch (statusCode) {
    case "WHATSAPP_COMPOSED":
      return "Message composed";
    case "WHATSAPP_OPENED":
      return "WhatsApp opened";
    case "WHATSAPP_SENT_MANUAL":
      return "Sent — manually confirmed";
    case "PROVIDER_DELIVERED":
      return "Delivered. Confirmed by the provider";
    case "PROVIDER_SENT":
      return "Sent. Confirmed by the provider";
    case "ERROR":
      return "Logging or communication error";
    default:
      return "No WhatsApp activity";
  }
}

export function formatWhatsAppTooltip(
  summary: LeadWhatsAppSummary | null | undefined,
  options?: { timeZone?: string | null; unavailable?: boolean; noPermission?: boolean },
): string {
  if (options?.noPermission) {
    return "WhatsApp unavailable — writer access required";
  }
  if (options?.unavailable) {
    return "WhatsApp unavailable — no valid mobile number";
  }
  if (!summary || summary.state === "NONE") {
    return "WhatsApp — no WhatsApp activity";
  }
  const label = whatsAppStatusLabel(summary.statusCode);
  const when = summary.occurredAt
    ? formatAdmissionDateTime(summary.occurredAt, options?.timeZone)
    : null;
  const parts = [
    `WhatsApp: ${label}`,
    when && when !== "—" ? when : null,
    summary.staffName ? summary.staffName : null,
    summary.errorMessage ? summary.errorMessage : null,
  ].filter(Boolean);
  return parts.join(" · ");
}
