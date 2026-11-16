/**
 * Pure policy for the QA-only WhatsApp diagnostic runtime status probe.
 *
 * Response is intentionally minimal: booleans + counts + commit SHA.
 * Never includes allowlist values, tokens, env dumps, or recipient numbers.
 */

import {
  ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID,
  isWhatsAppQaDiagnosticOnlyModeActive,
} from "@/lib/admissions/communications/whatsapp-qa-diagnostic-only-policy";
import { resolveWhatsAppDiagnosticAllowlist } from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import {
  QA_SUPABASE_PROJECT_REF,
  extractSupabaseProjectRefFromUrl,
  resolveDeploymentSurface,
  type DeploymentSurface,
} from "@/lib/env/supabase-deployment-isolation";

export type WhatsAppQaDiagnosticRuntimeStatus = {
  diagnostic_mode_active: boolean;
  allowlist_count: number;
  expected_test_phone_match: boolean;
  live_enabled: boolean;
  journeys_enabled_count: number;
  deployment_sha: string | null;
};

/**
 * Endpoint is available only off Production and only when both expected + URL
 * project refs are the QA Supabase project. Production always denied.
 */
export function canExposeWhatsAppQaDiagnosticRuntimeStatus(input: {
  vercelEnv?: string | null;
  vercel?: string | null;
  expectedProjectRef?: string | null;
  supabaseUrl?: string | null;
}): { allowed: true; surface: DeploymentSurface } | { allowed: false; surface: DeploymentSurface } {
  const surface = resolveDeploymentSurface({
    vercelEnv: input.vercelEnv,
    vercel: input.vercel,
  });
  if (surface === "production") {
    return { allowed: false, surface };
  }

  const expected = String(input.expectedProjectRef ?? "")
    .trim()
    .toLowerCase();
  if (!expected || expected !== QA_SUPABASE_PROJECT_REF) {
    return { allowed: false, surface };
  }

  const urlRef = extractSupabaseProjectRefFromUrl(input.supabaseUrl);
  if (!urlRef || urlRef !== QA_SUPABASE_PROJECT_REF) {
    return { allowed: false, surface };
  }

  return { allowed: true, surface };
}

export function resolveWhatsAppQaDiagnosticModeActiveForStatus(input: {
  modeFlag?: string | null;
  vercelEnv?: string | null;
  vercel?: string | null;
  expectedProjectRef?: string | null;
  supabaseUrl?: string | null;
}): boolean {
  return isWhatsAppQaDiagnosticOnlyModeActive(input);
}

export function resolveWhatsAppQaAllowlistCount(allowlistEnv: string | null | undefined): number {
  return resolveWhatsAppDiagnosticAllowlist(allowlistEnv).length;
}

export function resolveExpectedWhatsAppQaTestPhoneMatch(
  phoneNumberId: string | null | undefined,
): boolean {
  return String(phoneNumberId ?? "").trim() === ADMISSIONS_WHATSAPP_QA_APPROVED_TEST_PHONE_NUMBER_ID;
}

export function normalizeDeploymentSha(raw: string | null | undefined): string | null {
  const sha = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!sha) return null;
  // Git SHAs are 7–40 hex chars; reject anything else to avoid leaking misc env.
  if (!/^[0-9a-f]{7,40}$/.test(sha)) return null;
  return sha;
}

export function buildWhatsAppQaDiagnosticRuntimeStatus(input: {
  diagnosticModeActive: boolean;
  allowlistCount: number;
  expectedTestPhoneMatch: boolean;
  liveEnabled: boolean;
  journeysEnabledCount: number;
  deploymentSha: string | null | undefined;
}): WhatsAppQaDiagnosticRuntimeStatus {
  return {
    diagnostic_mode_active: input.diagnosticModeActive === true,
    allowlist_count: Math.max(0, Math.floor(Number(input.allowlistCount) || 0)),
    expected_test_phone_match: input.expectedTestPhoneMatch === true,
    live_enabled: input.liveEnabled === true,
    journeys_enabled_count: Math.max(0, Math.floor(Number(input.journeysEnabledCount) || 0)),
    deployment_sha: normalizeDeploymentSha(input.deploymentSha),
  };
}

const RUNTIME_STATUS_ALLOWED_KEYS = new Set([
  "diagnostic_mode_active",
  "allowlist_count",
  "expected_test_phone_match",
  "live_enabled",
  "journeys_enabled_count",
  "deployment_sha",
]);

/** Defense-in-depth: reject accidental sensitive key leakage before JSON serialize. */
export function assertWhatsAppQaDiagnosticRuntimeStatusSafe(
  payload: WhatsAppQaDiagnosticRuntimeStatus,
): void {
  for (const key of Object.keys(payload)) {
    if (!RUNTIME_STATUS_ALLOWED_KEYS.has(key)) {
      throw new Error(`Unexpected runtime status key: ${key}`);
    }
  }
  if (typeof payload.allowlist_count !== "number" || !Number.isFinite(payload.allowlist_count)) {
    throw new Error("allowlist_count must be a finite number");
  }
  if (
    typeof payload.journeys_enabled_count !== "number" ||
    !Number.isFinite(payload.journeys_enabled_count)
  ) {
    throw new Error("journeys_enabled_count must be a finite number");
  }
}
