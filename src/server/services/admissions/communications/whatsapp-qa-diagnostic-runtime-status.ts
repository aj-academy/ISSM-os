import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import {
  assertWhatsAppQaDiagnosticRuntimeStatusSafe,
  buildWhatsAppQaDiagnosticRuntimeStatus,
  canExposeWhatsAppQaDiagnosticRuntimeStatus,
  resolveExpectedWhatsAppQaTestPhoneMatch,
  resolveWhatsAppQaAllowlistCount,
  resolveWhatsAppQaDiagnosticModeActiveForStatus,
  type WhatsAppQaDiagnosticRuntimeStatus,
} from "@/lib/admissions/communications/whatsapp-qa-diagnostic-runtime-status-policy";
import { parseWhatsAppChannelSecurityConfig } from "@/lib/admissions/communications/whatsapp-security";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

function expectedProjectRefFromEnv(): string {
  return (
    process.env.ISSM_EXPECTED_SUPABASE_REF ||
    process.env.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ||
    process.env.ISSM_EXPECTED_SUPABASE_REF_BUILD ||
    ""
  );
}

function deploymentShaFromEnv(): string | null {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
    null
  );
}

/**
 * Read-only QA Preview probe for diagnostic-only gate activation.
 * Never writes. Never loads/decrypts channel secrets. Never returns recipients.
 */
export async function getWhatsAppQaDiagnosticRuntimeStatus(): Promise<WhatsAppQaDiagnosticRuntimeStatus> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }

  const env = getServerEnv();
  const exposure = canExposeWhatsAppQaDiagnosticRuntimeStatus({
    vercelEnv: process.env.VERCEL_ENV,
    vercel: process.env.VERCEL,
    expectedProjectRef: expectedProjectRefFromEnv(),
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
  });
  if (!exposure.allowed) {
    // Fail closed on Production / non-QA: look like a missing route.
    throw new AppError("NOT_FOUND", "Not found.");
  }

  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: channelRow } = await supabase
    .from("admission_communication_channels")
    .select("config")
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .maybeSingle();

  const security = parseWhatsAppChannelSecurityConfig(
    (channelRow?.config as Record<string, unknown> | null) ?? {},
  );

  const { count: journeysEnabledCount, error: journeysError } = await supabase
    .from("admission_whatsapp_journey_configs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("enabled", true);

  if (journeysError) {
    throw new AppError("INTERNAL_ERROR", "Journey status could not be loaded.");
  }

  const payload = buildWhatsAppQaDiagnosticRuntimeStatus({
    diagnosticModeActive: resolveWhatsAppQaDiagnosticModeActiveForStatus({
      modeFlag: env.ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE,
      vercelEnv: process.env.VERCEL_ENV,
      vercel: process.env.VERCEL,
      expectedProjectRef: expectedProjectRefFromEnv(),
      supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    }),
    allowlistCount: resolveWhatsAppQaAllowlistCount(env.ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST),
    expectedTestPhoneMatch: resolveExpectedWhatsAppQaTestPhoneMatch(security.phoneNumberId),
    liveEnabled: security.liveEnabled === true,
    journeysEnabledCount: journeysEnabledCount ?? 0,
    deploymentSha: deploymentShaFromEnv(),
  });

  assertWhatsAppQaDiagnosticRuntimeStatusSafe(payload);
  return payload;
}
