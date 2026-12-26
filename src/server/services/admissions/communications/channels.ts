import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { ADMISSION_COMMUNICATION_CHANNELS } from "@/lib/admissions/communications/policy";
import {
  parseWhatsAppChannelSecurityConfig,
  shouldCancelPendingWhatsAppJobs,
} from "@/lib/admissions/communications/whatsapp-security";
import {
  communicationChannelSecretsAad,
  decryptSecretPayload,
  encryptSecretPayload,
  isEncryptedSecretEnvelope,
  legacyPlaintextSecrets,
  parseSecretsEncryptionKey,
} from "@/lib/admissions/secret-encryption";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadOpsManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type {
  AdmissionCommunicationChannel,
  AdmissionCommunicationChannelRow,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function getSecretsEncryptionKey() {
  return parseSecretsEncryptionKey(getServerEnv().ADMISSIONS_SECRETS_ENCRYPTION_KEY);
}

function asChannel(row: unknown): AdmissionCommunicationChannelRow {
  const r = row as AdmissionCommunicationChannelRow;
  return {
    ...r,
    config:
      r.config && typeof r.config === "object" && !Array.isArray(r.config)
        ? (r.config as Record<string, unknown>)
        : {},
  };
}

/** Public-safe channel view — never includes secret values. */
export type AdmissionCommunicationChannelPublic = AdmissionCommunicationChannelRow & {
  secrets_status: "Configured" | "Not Configured";
};

function toPublic(row: AdmissionCommunicationChannelRow): AdmissionCommunicationChannelPublic {
  return {
    ...row,
    secrets_status: row.secrets_configured ? "Configured" : "Not Configured",
  };
}

export async function listCommunicationChannels(options?: {
  channel?: "EMAIL" | "WHATSAPP";
}): Promise<AdmissionCommunicationChannelPublic[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_communication_channels")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("channel", { ascending: true });
  if (options?.channel) query = query.eq("channel", options.channel);
  const { data, error } = await query;
  if (error) {
    logger.error("listCommunicationChannels failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => toPublic(asChannel(row)));
}

export async function ensureDefaultCommunicationChannels(options?: {
  channel?: "EMAIL" | "WHATSAPP";
}): Promise<AdmissionCommunicationChannelPublic[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const existing = await listCommunicationChannels(options);
  const have = new Set(existing.map((row) => row.channel));
  const channels = options?.channel ? [options.channel] : ADMISSION_COMMUNICATION_CHANNELS;
  for (const channel of channels) {
    if (have.has(channel)) continue;
    const { error } = await supabase.from("admission_communication_channels").insert({
      institution_id: institutionId,
      channel,
      enabled: false,
      config: {},
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    });
    if (error && error.code !== "23505") {
      logger.error("ensureDefaultCommunicationChannels failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
  }
  return listCommunicationChannels(options);
}

export async function cancelPendingWhatsAppJobs(input: {
  institutionId: string;
  reason: string;
}): Promise<number> {
  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("admissions_cancel_pending_whatsapp_jobs", {
    p_institution_id: input.institutionId,
    p_reason: input.reason.slice(0, 120),
  });
  if (error) {
    logger.error("cancelPendingWhatsAppJobs failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return typeof data === "number" ? data : Number(data ?? 0);
}

export async function upsertCommunicationChannelConfig(input: {
  channel: AdmissionCommunicationChannel;
  enabled?: boolean;
  config?: Record<string, unknown>;
}): Promise<AdmissionCommunicationChannelPublic> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!ADMISSION_COMMUNICATION_CHANNELS.includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Invalid channel.");
  }
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  await ensureDefaultCommunicationChannels();

  const { data: existingRow } = await supabase
    .from("admission_communication_channels")
    .select("id, enabled, config")
    .eq("institution_id", institutionId)
    .eq("channel", input.channel)
    .maybeSingle();
  if (!existingRow) throw new AppError("NOT_FOUND", "Channel was not found.");

  const previousConfig =
    existingRow.config && typeof existingRow.config === "object" && !Array.isArray(existingRow.config)
      ? (existingRow.config as Record<string, unknown>)
      : {};
  const previousWa = parseWhatsAppChannelSecurityConfig(previousConfig);

  const incoming = { ...(input.config ?? {}) };
  for (const key of Object.keys(incoming)) {
    if (/token|secret|password|api[_-]?key|access[_-]?token/i.test(key)) {
      delete incoming[key];
    }
  }

  const mergedConfig =
    input.config !== undefined ? { ...previousConfig, ...incoming } : previousConfig;

  // Never persist secret-like keys into visible config JSON.
  for (const key of Object.keys(mergedConfig)) {
    if (/token|secret|password|api[_-]?key|access[_-]?token/i.test(key)) {
      delete mergedConfig[key];
    }
  }

  const patch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
    updated_at: new Date().toISOString(),
  };
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.config !== undefined) patch.config = mergedConfig;

  const { data, error } = await supabase
    .from("admission_communication_channels")
    .update(patch)
    .eq("institution_id", institutionId)
    .eq("channel", input.channel)
    .select("*")
    .maybeSingle();
  if (error) {
    logger.error("upsertCommunicationChannelConfig failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Channel was not found.");

  if (input.channel === "WHATSAPP") {
    const nextEnabled = Boolean(data.enabled);
    const nextWa = parseWhatsAppChannelSecurityConfig(
      data.config && typeof data.config === "object" && !Array.isArray(data.config)
        ? (data.config as Record<string, unknown>)
        : {},
    );
    if (
      shouldCancelPendingWhatsAppJobs({
        previousEnabled: Boolean(existingRow.enabled),
        previousLiveEnabled: previousWa.liveEnabled,
        nextEnabled,
        nextLiveEnabled: nextWa.liveEnabled,
      })
    ) {
      const reason = !nextEnabled ? "CHANNEL_DISABLED" : "LIVE_KILL_SWITCH";
      const cancelled = await cancelPendingWhatsAppJobs({ institutionId, reason });
      await writeAuditLog({
        institutionId,
        actorUserId: ctx.session.user.id,
        actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
        action: "WHATSAPP_PENDING_JOBS_CANCELLED",
        entityType: "ADMISSION_COMMUNICATION_CHANNEL",
        entityId: data.id,
        after: { reason, cancelled },
      });
    }
  }

  return toPublic(asChannel(data));
}

/**
 * Store channel secrets via service-role only. Values are never returned.
 */
export async function upsertCommunicationChannelSecrets(input: {
  channel: AdmissionCommunicationChannel;
  secrets: Record<string, string>;
}): Promise<{ secretsConfigured: true }> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;

  await ensureDefaultCommunicationChannels();

  const auth = await createAuthenticatedServerClient();
  const { data: channelRow } = await auth
    .from("admission_communication_channels")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("channel", input.channel)
    .maybeSingle();
  if (!channelRow) throw new AppError("NOT_FOUND", "Channel was not found.");

  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.secrets)) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (trimmed.length > 4000) {
      throw new AppError("VALIDATION_ERROR", "Secret value is too long.");
    }
    cleaned[key] = trimmed;
  }
  if (Object.keys(cleaned).length === 0) {
    throw new AppError("VALIDATION_ERROR", "Provide at least one secret value.");
  }

  const encryptionKey = getSecretsEncryptionKey();
  if (!encryptionKey) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Secret encryption is not configured on the server. Secrets were not saved.",
    );
  }

  const service = createServiceRoleClient();
  const aad = communicationChannelSecretsAad(institutionId, channelRow.id);
  const { data: existing } = await service
    .from("admission_communication_channel_secrets")
    .select("secret_payload")
    .eq("channel_id", channelRow.id)
    .eq("institution_id", institutionId)
    .maybeSingle();

  let previous: Record<string, string> = {};
  if (existing?.secret_payload) {
    if (isEncryptedSecretEnvelope(existing.secret_payload)) {
      try {
        previous = decryptSecretPayload(existing.secret_payload, encryptionKey, aad);
      } catch {
        throw new AppError(
          "INTERNAL_ERROR",
          "Existing channel secrets could not be decrypted. Secrets were not changed.",
        );
      }
    } else {
      previous = legacyPlaintextSecrets(existing.secret_payload) ?? {};
    }
  }
  const merged = { ...previous, ...cleaned };

  const { error: upsertError } = await service.from("admission_communication_channel_secrets").upsert(
    {
      channel_id: channelRow.id,
      institution_id: institutionId,
      secret_payload: encryptSecretPayload(merged, encryptionKey, aad),
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "channel_id" },
  );
  if (upsertError) {
    logger.error("upsertCommunicationChannelSecrets failed", { code: upsertError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await auth
    .from("admission_communication_channels")
    .update({
      secrets_configured: true,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", channelRow.id)
    .eq("institution_id", institutionId);

  return { secretsConfigured: true };
}

/**
 * Public-safe WhatsApp Business readiness for Lead Profile composer.
 * Never returns secrets. Uses authenticated RLS (Lead Ops managers see channel
 * rows; other staff get providerConfigured=false without error).
 * Free-text in-app send remains unavailable even when configured — only template
 * automation via Graph API is implemented server-side.
 */
export async function getWhatsAppComposerCapability(): Promise<{
  channelEnabled: boolean;
  secretsConfigured: boolean;
  providerConfigured: boolean;
}> {
  requireConfigured();
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_channels")
    .select("enabled, secrets_configured")
    .eq("channel", "WHATSAPP")
    .maybeSingle();
  if (error || !data) {
    return { channelEnabled: false, secretsConfigured: false, providerConfigured: false };
  }
  const channelEnabled = Boolean(data.enabled);
  const secretsConfigured = Boolean(data.secrets_configured);
  return {
    channelEnabled,
    secretsConfigured,
    providerConfigured: channelEnabled && secretsConfigured,
  };
}

/** Service-role secret fetch for workers — never return to clients. */
export async function loadCommunicationChannelSecrets(
  institutionId: string,
  channel: AdmissionCommunicationChannel,
): Promise<{
  channelId: string;
  enabled: boolean;
  secrets: Record<string, string>;
  config: Record<string, unknown>;
}> {
  const service = createServiceRoleClient();
  const { data: channelRow } = await service
    .from("admission_communication_channels")
    .select("id, config, enabled, secrets_configured")
    .eq("institution_id", institutionId)
    .eq("channel", channel)
    .maybeSingle();
  if (!channelRow) {
    return { channelId: "", enabled: false, secrets: {}, config: {} };
  }

  const config = (channelRow.config as Record<string, unknown>) ?? {};
  const enabled = Boolean(channelRow.enabled);

  const { data: secretRow } = await service
    .from("admission_communication_channel_secrets")
    .select("secret_payload")
    .eq("channel_id", channelRow.id)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (!secretRow?.secret_payload) {
    return {
      channelId: channelRow.id,
      enabled,
      secrets: {},
      config,
    };
  }

  const key = getSecretsEncryptionKey();
  const aad = communicationChannelSecretsAad(institutionId, channelRow.id);
  let secrets: Record<string, string> = {};
  if (isEncryptedSecretEnvelope(secretRow.secret_payload)) {
    if (key) {
      try {
        secrets = decryptSecretPayload(secretRow.secret_payload, key, aad);
      } catch {
        logger.warn("Communication channel secrets could not be decrypted", { channel });
      }
    }
  } else {
    secrets = legacyPlaintextSecrets(secretRow.secret_payload) ?? {};
  }

  return {
    channelId: channelRow.id,
    enabled,
    secrets,
    config,
  };
}
