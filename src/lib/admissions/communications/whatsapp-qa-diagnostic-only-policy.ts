/**
 * QA diagnostic-only WhatsApp outbound gate (pure policy).
 *
 * When active, every WhatsApp Cloud API send must be:
 * - trigger_source DIAGNOSTIC
 * - template code WHATSAPP_LIVE_QA
 * - Meta TEST phone_number_id only
 * - exactly one allowlisted recipient, matching the send target
 *
 * Mode is disabled by default. It never activates on Production Vercel
 * surfaces, and never activates unless expected + URL project refs are QA.
 */

import {
  ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
  isWhatsAppDiagnosticRecipientAllowed,
  resolveWhatsAppDiagnosticAllowlist,
} from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import {
  QA_SUPABASE_PROJECT_REF,
  extractSupabaseProjectRefFromUrl,
  resolveDeploymentSurface,
} from "@/lib/env/supabase-deployment-isolation";
import { normalizeWhatsAppE164 } from "@/lib/admissions/communications/whatsapp-security";

/** Explicit server env flag — default off. */
export const ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE_KEY =
  "ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE" as const;

/** Approved Meta Cloud API TEST Phone Number ID for ISSM WhatsApp QA. */
export const ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID = "108251455562492" as const;

export type WhatsAppQaDiagnosticOnlyDenyReason =
  | "MODE_INACTIVE"
  | "SESSION_MESSAGE_BLOCKED"
  | "NON_DIAGNOSTIC_BLOCKED"
  | "WRONG_TEMPLATE_CODE"
  | "WRONG_PHONE_NUMBER_ID"
  | "ALLOWLIST_NOT_EXACTLY_ONE"
  | "RECIPIENT_NOT_ALLOWLISTED"
  | "INVALID_RECIPIENT";

export type WhatsAppQaDiagnosticOnlyGateResult =
  | { allowed: true; modeActive: boolean }
  | {
      allowed: false;
      modeActive: true;
      reason: Exclude<WhatsAppQaDiagnosticOnlyDenyReason, "MODE_INACTIVE">;
      message: string;
      /** Permanent — never retry under this mode. */
      retryable: false;
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED";
    };

export function parseExplicitEnvTrue(value: string | null | undefined): boolean {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/**
 * True only when the operator flag is on AND deployment identity is conclusively QA.
 * Production surfaces always return false (flag ignored).
 */
export function isWhatsAppQaDiagnosticOnlyModeActive(input: {
  modeFlag?: string | null;
  vercelEnv?: string | null;
  vercel?: string | null;
  expectedProjectRef?: string | null;
  supabaseUrl?: string | null;
}): boolean {
  if (!parseExplicitEnvTrue(input.modeFlag)) return false;

  const surface = resolveDeploymentSurface({
    vercelEnv: input.vercelEnv,
    vercel: input.vercel,
  });
  if (surface === "production") return false;

  const expected = String(input.expectedProjectRef ?? "")
    .trim()
    .toLowerCase();
  // Fail closed: must be exactly the QA ref (excludes Production and any other ref).
  if (!expected || expected !== QA_SUPABASE_PROJECT_REF) return false;

  const urlRef = extractSupabaseProjectRefFromUrl(input.supabaseUrl);
  if (!urlRef || urlRef !== QA_SUPABASE_PROJECT_REF) return false;

  return true;
}

/**
 * Final outbound gate. When mode is inactive, always allows (Production unchanged).
 * When active, refuses every path that is not the single allowlisted diagnostic send.
 */
export function evaluateWhatsAppQaDiagnosticOnlySend(input: {
  modeActive: boolean;
  /** Session text/media must never bypass. */
  isSessionMessage?: boolean;
  triggerSource?: string | null;
  templateCode?: string | null;
  phoneNumberId?: string | null;
  /** Raw or +E.164 recipient — normalized internally. */
  recipientMobile?: string | null;
  allowlistEnv?: string | null;
}): WhatsAppQaDiagnosticOnlyGateResult {
  if (!input.modeActive) {
    return { allowed: true, modeActive: false };
  }

  if (input.isSessionMessage === true) {
    return {
      allowed: false,
      modeActive: true,
      reason: "SESSION_MESSAGE_BLOCKED",
      message:
        "QA diagnostic-only mode blocks WhatsApp session messages. Use the diagnostic template path only.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  if (String(input.triggerSource ?? "").trim() !== "DIAGNOSTIC") {
    return {
      allowed: false,
      modeActive: true,
      reason: "NON_DIAGNOSTIC_BLOCKED",
      message:
        "QA diagnostic-only mode blocks non-diagnostic WhatsApp sends (manual, inbox, automation, journeys, retries).",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  if (String(input.templateCode ?? "").trim() !== ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE) {
    return {
      allowed: false,
      modeActive: true,
      reason: "WRONG_TEMPLATE_CODE",
      message: `QA diagnostic-only mode requires template code ${ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE}.`,
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  if (
    String(input.phoneNumberId ?? "").trim() !== ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID
  ) {
    return {
      allowed: false,
      modeActive: true,
      reason: "WRONG_PHONE_NUMBER_ID",
      message: "QA diagnostic-only mode allows only the approved Meta TEST Phone Number ID.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  const allowlist = resolveWhatsAppDiagnosticAllowlist(input.allowlistEnv);
  if (allowlist.length !== 1) {
    return {
      allowed: false,
      modeActive: true,
      reason: "ALLOWLIST_NOT_EXACTLY_ONE",
      message:
        "QA diagnostic-only mode requires ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST to contain exactly one recipient.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  const recipient = normalizeWhatsAppE164(input.recipientMobile);
  if (!recipient) {
    return {
      allowed: false,
      modeActive: true,
      reason: "INVALID_RECIPIENT",
      message: "QA diagnostic-only mode requires a valid E.164 recipient.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  if (!isWhatsAppDiagnosticRecipientAllowed(recipient, input.allowlistEnv)) {
    return {
      allowed: false,
      modeActive: true,
      reason: "RECIPIENT_NOT_ALLOWLISTED",
      message: "Recipient is not the single approved WhatsApp diagnostic allowlist entry.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  // Belt-and-braces: must equal the sole allowlist entry.
  if (allowlist[0]?.e164 !== recipient) {
    return {
      allowed: false,
      modeActive: true,
      reason: "RECIPIENT_NOT_ALLOWLISTED",
      message: "Recipient is not the single approved WhatsApp diagnostic allowlist entry.",
      retryable: false,
      category: "QA_DIAGNOSTIC_ONLY_BLOCKED",
    };
  }

  return { allowed: true, modeActive: true };
}
