import "server-only";

import { getServerEnv } from "@/lib/env/server";
import {
  evaluateWhatsAppQaDiagnosticOnlySend,
  isWhatsAppQaDiagnosticOnlyModeActive,
  type WhatsAppQaDiagnosticOnlyGateResult,
} from "@/lib/admissions/communications/whatsapp-qa-diagnostic-only-policy";

/** Resolve whether QA diagnostic-only mode is active for this deployment. */
export function isWhatsAppQaDiagnosticOnlyModeEnabledFromEnv(): boolean {
  const env = getServerEnv();
  return isWhatsAppQaDiagnosticOnlyModeActive({
    modeFlag: env.ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE,
    vercelEnv: process.env.VERCEL_ENV,
    vercel: process.env.VERCEL,
    expectedProjectRef:
      process.env.ISSM_EXPECTED_SUPABASE_REF ||
      process.env.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ||
      process.env.ISSM_EXPECTED_SUPABASE_REF_BUILD,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
  });
}

export function evaluateWhatsAppQaDiagnosticOnlyOutbound(input: {
  isSessionMessage?: boolean;
  triggerSource?: string | null;
  templateCode?: string | null;
  phoneNumberId?: string | null;
  recipientMobile?: string | null;
}): WhatsAppQaDiagnosticOnlyGateResult {
  const env = getServerEnv();
  return evaluateWhatsAppQaDiagnosticOnlySend({
    modeActive: isWhatsAppQaDiagnosticOnlyModeEnabledFromEnv(),
    isSessionMessage: input.isSessionMessage === true,
    triggerSource: input.triggerSource,
    templateCode: input.templateCode,
    phoneNumberId: input.phoneNumberId,
    recipientMobile: input.recipientMobile,
    allowlistEnv: env.ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST,
  });
}
