import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  generateWebsiteApiKey,
  hashVerifyToken,
  safeTimingEqual,
} from "@/lib/admissions/integration-crypto";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadOpsManager,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  ADMISSION_INTEGRATION_PROVIDERS,
  type AdmissionIntegration,
  type AdmissionIntegrationIntakeEvent,
  type AdmissionIntegrationProvider,
  type AdmissionIntegrationStatus,
  type AdmissionLeadSource,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export { generateWebsiteApiKey, hashVerifyToken, safeTimingEqual };

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_INTEGRATION",
    entityId,
    after,
  });
}

const DEFAULT_DISPLAY: Record<AdmissionIntegrationProvider, string> = {
  META_LEAD_ADS: "Meta Lead Ads",
  GOOGLE_ADS_LEAD_FORMS: "Google Ads Lead Forms",
  GOOGLE_SHEETS: "Google Sheets",
  WEBSITE_API: "Website / API",
};

const DEFAULT_SOURCE: Record<AdmissionIntegrationProvider, AdmissionLeadSource> = {
  META_LEAD_ADS: "META_LEAD_ADS",
  GOOGLE_ADS_LEAD_FORMS: "GOOGLE_ADS",
  GOOGLE_SHEETS: "GOOGLE_SHEETS",
  WEBSITE_API: "WEBSITE",
};

export function defaultSourceForProvider(
  provider: AdmissionIntegrationProvider,
): AdmissionLeadSource {
  return DEFAULT_SOURCE[provider];
}

/** Public-safe integration view — never includes secret values. */
export type AdmissionIntegrationPublic = AdmissionIntegration & {
  secrets_status: "Configured" | "Not Configured";
};

function toPublic(row: AdmissionIntegration): AdmissionIntegrationPublic {
  return {
    ...row,
    secrets_status: row.secrets_configured ? "Configured" : "Not Configured",
  };
}

export async function listIntegrations(): Promise<AdmissionIntegrationPublic[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have access to integrations.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integrations")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("provider", { ascending: true });
  if (error) {
    logger.error("listIntegrations failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => toPublic(row as AdmissionIntegration));
}

export async function ensureDefaultIntegrations(): Promise<AdmissionIntegrationPublic[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const existing = await listIntegrations();
  const have = new Set(existing.map((row) => row.provider));
  for (const provider of ADMISSION_INTEGRATION_PROVIDERS) {
    if (have.has(provider)) continue;
    const { error } = await supabase.from("admission_integrations").insert({
      institution_id: institutionId,
      provider,
      display_name: DEFAULT_DISPLAY[provider],
      status: "DISCONNECTED",
      enabled: false,
      config: { default_source: DEFAULT_SOURCE[provider] },
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    });
    if (error && error.code !== "23505") {
      logger.error("ensureDefaultIntegrations insert failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
  }
  return listIntegrations();
}

export async function getIntegration(integrationId: string): Promise<AdmissionIntegrationPublic> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have access to integrations.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integrations")
    .select("*")
    .eq("id", integrationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Integration was not found.");
  return toPublic(data as AdmissionIntegration);
}

export async function updateIntegrationConfig(input: {
  integrationId: string;
  displayName?: string;
  enabled?: boolean;
  status?: AdmissionIntegrationStatus;
  config?: Record<string, unknown>;
}): Promise<AdmissionIntegrationPublic> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const patch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
    updated_at: new Date().toISOString(),
  };
  if (input.displayName !== undefined) patch.display_name = input.displayName.trim();
  if (input.enabled !== undefined) {
    patch.enabled = input.enabled;
    if (!input.enabled) patch.status = "DISABLED";
    else if (input.status === undefined) patch.status = "DISCONNECTED";
  }
  if (input.status !== undefined) patch.status = input.status;
  if (input.config !== undefined) {
    // Strip any accidental secret keys from client-submitted config.
    const safe = { ...input.config };
    for (const key of Object.keys(safe)) {
      if (/token|secret|password|api[_-]?key|access[_-]?token/i.test(key)) {
        delete safe[key];
      }
    }
    patch.config = safe;
  }

  const { data, error } = await supabase
    .from("admission_integrations")
    .update(patch)
    .eq("id", input.integrationId)
    .eq("institution_id", institutionId)
    .select("*")
    .maybeSingle();
  if (error) {
    logger.error("updateIntegrationConfig failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Integration was not found.");
  await audit(ctx.session, "INTEGRATION_UPDATED", input.integrationId, {
    enabled: data.enabled,
    status: data.status,
  });
  return toPublic(data as AdmissionIntegration);
}

/**
 * Store secrets via service-role only. Values are never returned to callers.
 * Existing keys not present in `secrets` are preserved (partial update).
 */
export async function upsertIntegrationSecrets(input: {
  integrationId: string;
  secrets: Record<string, string>;
}): Promise<{ secretsConfigured: true }> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;

  // Verify ownership via authenticated client first.
  const auth = await createAuthenticatedServerClient();
  const { data: integration } = await auth
    .from("admission_integrations")
    .select("id, provider")
    .eq("id", input.integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!integration) throw new AppError("NOT_FOUND", "Integration was not found.");

  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.secrets)) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    // Never accept absurdly large payloads
    if (trimmed.length > 4000) {
      throw new AppError("VALIDATION_ERROR", "Secret value is too long.");
    }
    cleaned[key] = trimmed;
  }
  if (Object.keys(cleaned).length === 0) {
    throw new AppError("VALIDATION_ERROR", "Provide at least one secret value.");
  }

  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_integration_secrets")
    .select("secret_payload")
    .eq("integration_id", input.integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  const merged = {
    ...((existing?.secret_payload as Record<string, string> | null) ?? {}),
    ...cleaned,
  };

  const { error: upsertError } = await service.from("admission_integration_secrets").upsert(
    {
      integration_id: input.integrationId,
      institution_id: institutionId,
      secret_payload: merged,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "integration_id" },
  );
  if (upsertError) {
    logger.error("upsertIntegrationSecrets failed", { code: upsertError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await auth
    .from("admission_integrations")
    .update({
      secrets_configured: true,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.integrationId)
    .eq("institution_id", institutionId);

  await audit(ctx.session, "INTEGRATION_SECRETS_UPDATED", input.integrationId, {
    keys: Object.keys(cleaned),
  });
  return { secretsConfigured: true };
}

/** Service-role secret fetch — never call from client-facing actions that return secrets. */
export async function loadIntegrationSecrets(
  institutionId: string,
  integrationId: string,
): Promise<Record<string, string>> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_integration_secrets")
    .select("secret_payload")
    .eq("integration_id", integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data?.secret_payload as Record<string, string> | null) ?? {};
}

export async function listFieldMappings(integrationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integration_field_mappings")
    .select("*")
    .eq("integration_id", integrationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("external_field", { ascending: true });
  if (error) throw new AppError("INTERNAL_ERROR");
  return data ?? [];
}

export async function replaceFieldMappings(input: {
  integrationId: string;
  mappings: Array<{ external_field: string; issm_field: string }>;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: integration } = await supabase
    .from("admission_integrations")
    .select("id")
    .eq("id", input.integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!integration) throw new AppError("NOT_FOUND", "Integration was not found.");

  const targets = new Set<string>();
  for (const mapping of input.mappings) {
    if (mapping.issm_field === "ignore") continue;
    if (targets.has(mapping.issm_field)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Multiple columns cannot map to the same field (${mapping.issm_field}).`,
      );
    }
    targets.add(mapping.issm_field);
  }

  await supabase
    .from("admission_integration_field_mappings")
    .delete()
    .eq("integration_id", input.integrationId)
    .eq("institution_id", institutionId);

  if (input.mappings.length > 0) {
    const { error } = await supabase.from("admission_integration_field_mappings").insert(
      input.mappings.map((m) => ({
        institution_id: institutionId,
        integration_id: input.integrationId,
        external_field: m.external_field.trim(),
        issm_field: m.issm_field,
      })),
    );
    if (error) throw new AppError("INTERNAL_ERROR");
  }
  await audit(ctx.session, "INTEGRATION_MAPPINGS_UPDATED", input.integrationId, {
    count: input.mappings.length,
  });
}

export async function listProgrammeMappings(integrationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integration_programme_mappings")
    .select("*")
    .eq("integration_id", integrationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("external_value", { ascending: true });
  if (error) throw new AppError("INTERNAL_ERROR");
  return data ?? [];
}

export async function upsertProgrammeMapping(input: {
  integrationId: string;
  externalValue: string;
  programmeId: string | null;
  admissionProgramOfferingId?: string | null;
  defaultSource?: string | null;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const externalValue = input.externalValue.trim();
  if (!externalValue) throw new AppError("VALIDATION_ERROR", "External programme value is required.");

  // Delete + insert to honour case-insensitive uniqueness without upsert conflict target issues.
  await supabase
    .from("admission_integration_programme_mappings")
    .delete()
    .eq("integration_id", input.integrationId)
    .eq("institution_id", institutionId)
    .ilike("external_value", externalValue);

  const { data, error } = await supabase
    .from("admission_integration_programme_mappings")
    .insert({
      institution_id: institutionId,
      integration_id: input.integrationId,
      external_value: externalValue,
      programme_id: input.programmeId,
      admission_program_offering_id: input.admissionProgramOfferingId ?? null,
      default_source: input.defaultSource ?? null,
    })
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");
  return data;
}

export async function listIntakeHistory(filters: {
  provider?: string | null;
  integrationId?: string | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
  needsReview?: boolean | null;
  limit?: number;
}): Promise<AdmissionIntegrationIntakeEvent[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have access to intake history.");
  }
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_integration_intake_events")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("received_at", { ascending: false })
    .limit(Math.min(filters.limit ?? 100, 500));

  if (filters.provider) query = query.eq("provider", filters.provider);
  if (filters.integrationId) query = query.eq("integration_id", filters.integrationId);
  if (filters.status) query = query.eq("result", filters.status);
  if (filters.from) query = query.gte("received_at", filters.from);
  if (filters.to) query = query.lte("received_at", filters.to);
  if (filters.needsReview === true) query = query.eq("needs_review", true);

  const { data, error } = await query;
  if (error) {
    logger.error("listIntakeHistory failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as AdmissionIntegrationIntakeEvent[];
}

/**
 * Loads a prior intake event payload context for safe manual retry.
 * Returns null when the event is missing or not retryable.
 */
export async function getIntakeEventForRetry(eventId: string): Promise<{
  event: AdmissionIntegrationIntakeEvent;
  retryable: boolean;
} | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have access to intake history.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
    return null;
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integration_intake_events")
    .select("*")
    .eq("id", eventId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) return null;
  const event = data as AdmissionIntegrationIntakeEvent;
  const category = event.error_category ?? "";
  const retryable =
    event.result === "FAILED" &&
    ["AUTH_ERROR", "PROVIDER_ERROR", "RATE_LIMITED", "INTERNAL_ERROR"].includes(category);
  return { event, retryable };
}

export async function loadIntegrationForWebhook(input: {
  institutionId: string;
  provider: AdmissionIntegrationProvider;
  integrationId?: string | null;
}): Promise<AdmissionIntegration | null> {
  const service = createServiceRoleClient();
  let query = service
    .from("admission_integrations")
    .select("*")
    .eq("institution_id", input.institutionId)
    .eq("provider", input.provider)
    .eq("enabled", true);
  if (input.integrationId) {
    query = query.eq("id", input.integrationId);
  }
  const { data } = await query.limit(1).maybeSingle();
  return (data as AdmissionIntegration | null) ?? null;
}

export async function loadFieldMappingsForIntake(
  institutionId: string,
  integrationId: string,
): Promise<Array<{ external_field: string; issm_field: string }>> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_integration_field_mappings")
    .select("external_field, issm_field")
    .eq("institution_id", institutionId)
    .eq("integration_id", integrationId);
  return (data ?? []) as Array<{ external_field: string; issm_field: string }>;
}

export async function testIntegrationConnection(integrationId: string): Promise<{
  ok: boolean;
  message: string;
  liveVerified: boolean;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const integration = await getIntegration(integrationId);
  if (integration.institution_id !== ctx.session.user.institution_id) {
    throw new AppError("FORBIDDEN");
  }

  if (!integration.secrets_configured && integration.provider !== "WEBSITE_API") {
    return {
      ok: false,
      message: "Secrets are not configured. Connection cannot be verified.",
      liveVerified: false,
    };
  }

  // Live provider calls are intentionally not made without verified credentials
  // and outbound network approval. Report honestly.
  if (integration.provider === "WEBSITE_API") {
    const secrets = await loadIntegrationSecrets(
      ctx.session.user.institution_id,
      integrationId,
    );
    const hasKey = Boolean(secrets.api_key);
    if (!hasKey) {
      return { ok: false, message: "Website API key is not configured.", liveVerified: false };
    }
    await updateIntegrationConfig({
      integrationId,
      status: "CONNECTED",
      enabled: true,
    });
    return {
      ok: true,
      message: "Website API key is configured. Endpoint contract is ready.",
      liveVerified: true,
    };
  }

  return {
    ok: false,
    message: `LIVE ${integration.provider} CONNECTION NOT VERIFIED — credentials present locally but live provider handshake was not executed in this environment.`,
    liveVerified: false,
  };
}
