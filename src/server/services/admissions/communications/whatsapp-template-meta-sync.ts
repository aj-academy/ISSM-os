import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  isAdmissionTemplateMetaCategory,
  mapMetaGraphTemplateStatus,
  type AdmissionTemplateMetaStatus,
} from "@/lib/admissions/communications/template-manager-policy";
import {
  WHATSAPP_GRAPH_API_VERSION_DEFAULT,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import type { RoleCode } from "@/types/roles";

export type WhatsAppTemplateMetaSyncResult = {
  ok: true;
  synced: number;
  unchanged: number;
  missingOnMeta: number;
  skippedNoName: number;
  connectionReady: boolean;
  message: string;
};

type MetaTemplateRow = {
  id?: string;
  name?: string;
  status?: string;
  category?: string;
  language?: string;
  rejected_reason?: string;
};

/**
 * Read-only Meta Graph sync of message template statuses into CRM.
 * Never submits templates, never sends messages, never changes channel credentials.
 * Does not invent APPROVED — only stores mapped provider statuses.
 */
export async function syncWhatsAppTemplateMetaStatuses(): Promise<WhatsAppTemplateMetaSyncResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token || secrets.ACCESS_TOKEN || secrets.whatsapp_access_token || "";
  const wabaId = security.wabaId;
  const graphVersion = security.graphApiVersion || WHATSAPP_GRAPH_API_VERSION_DEFAULT;

  if (!enabled || !accessToken || !wabaId) {
    return {
      ok: true,
      synced: 0,
      unchanged: 0,
      missingOnMeta: 0,
      skippedNoName: 0,
      connectionReady: false,
      message:
        "Cloud API connection is not ready for Meta template status sync. CRM statuses were left unchanged.",
    };
  }

  const url = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(wabaId)}/message_templates?fields=id,name,status,category,language,rejected_reason&limit=100`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = (await response.json()) as {
    data?: MetaTemplateRow[];
    error?: { message?: string; code?: number };
  };
  if (!response.ok) {
    logger.warn("WhatsApp Meta template sync failed", {
      status: response.status,
      code: payload.error?.code,
    });
    throw new AppError(
      "VALIDATION_ERROR",
      payload.error?.message
        ? `Meta template sync failed: ${payload.error.message}`
        : "Meta template sync failed. Check Cloud API access to the WABA.",
    );
  }

  const byName = new Map<string, MetaTemplateRow>();
  for (const row of payload.data ?? []) {
    const name = String(row.name ?? "")
      .trim()
      .toLowerCase();
    if (name) byName.set(name, row);
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: templates, error } = await supabase
    .from("admission_communication_templates")
    .select("id, whatsapp_template_name, meta_status, meta_category, meta_template_id")
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP");
  if (error) {
    logger.error("syncWhatsAppTemplateMetaStatuses list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  let synced = 0;
  let unchanged = 0;
  let missingOnMeta = 0;
  let skippedNoName = 0;
  const now = new Date().toISOString();

  for (const template of templates ?? []) {
    const name = String(template.whatsapp_template_name ?? "")
      .trim()
      .toLowerCase();
    if (!name) {
      skippedNoName += 1;
      continue;
    }
    const meta = byName.get(name);
    if (!meta) {
      missingOnMeta += 1;
      continue;
    }
    const mappedStatus = mapMetaGraphTemplateStatus(meta.status);
    if (!mappedStatus) {
      unchanged += 1;
      continue;
    }
    const nextCategory =
      typeof meta.category === "string" && isAdmissionTemplateMetaCategory(meta.category.toUpperCase())
        ? meta.category.toUpperCase()
        : template.meta_category;
    const patch: Record<string, unknown> = {
      meta_status: mappedStatus as AdmissionTemplateMetaStatus,
      meta_last_synced_at: now,
      updated_at: now,
      updated_by: ctx.session.user.id,
    };
    if (meta.id) patch.meta_template_id = String(meta.id);
    if (nextCategory) patch.meta_category = nextCategory;
    if (mappedStatus === "REJECTED") {
      patch.meta_rejection_reason = meta.rejected_reason
        ? String(meta.rejected_reason).slice(0, 2000)
        : null;
    }

    const previousStatus = template.meta_status;
    if (
      previousStatus === mappedStatus &&
      template.meta_template_id === (meta.id ? String(meta.id) : template.meta_template_id) &&
      template.meta_category === (nextCategory ?? template.meta_category)
    ) {
      unchanged += 1;
      // Still stamp last synced so operators know the read succeeded.
      await supabase
        .from("admission_communication_templates")
        .update({ meta_last_synced_at: now, updated_at: now })
        .eq("id", template.id)
        .eq("institution_id", institutionId);
      continue;
    }

    const { error: updateError } = await supabase
      .from("admission_communication_templates")
      .update(patch)
      .eq("id", template.id)
      .eq("institution_id", institutionId);
    if (updateError) {
      logger.error("syncWhatsAppTemplateMetaStatuses update failed", { code: updateError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    synced += 1;
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_TEMPLATE_META_SYNCED",
    entityType: "ADMISSION_COMMUNICATION_TEMPLATE",
    entityId: institutionId,
    after: { synced, unchanged, missingOnMeta, skippedNoName, wabaId },
  });

  return {
    ok: true,
    synced,
    unchanged,
    missingOnMeta,
    skippedNoName,
    connectionReady: true,
    message: `Synced ${synced} template status(es) from Meta. ${unchanged} unchanged. ${missingOnMeta} CRM name(s) not found on the connected WABA.`,
  };
}
