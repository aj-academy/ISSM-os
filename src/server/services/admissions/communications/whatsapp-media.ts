import "server-only";

import { isAllowedWhatsAppMediaMime } from "@/lib/admissions/communications/whatsapp-inbox-policy";
import {
  WHATSAPP_GRAPH_REQUEST_TIMEOUT_MS,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { assertRowVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";

/**
 * Server-side Meta media retrieval for inbox display.
 * Never returns access tokens or long-lived signed URLs to the browser.
 * Streams bytes only after institution + conversation authorization.
 */
export async function fetchWhatsAppMediaForStaff(input: {
  messageId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ bytes: ArrayBuffer; contentType: string; filename: string | null }> {
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeads && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have access to WhatsApp media.");
  }
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_whatsapp_messages", input.messageId, { service });

  const { data: message, error } = await service
    .from("admission_whatsapp_messages")
    .select(
      "id, institution_id, conversation_id, media_id, media_mime_type, media_filename, direction",
    )
    .eq("id", input.messageId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error || !message) {
    throw new AppError("NOT_FOUND", "Message was not found.");
  }
  if (!message.media_id) {
    throw new AppError("VALIDATION_ERROR", "This message has no retrievable media.");
  }

  await assertRowVisibleToActor(
    scopeCtx,
    "admission_whatsapp_conversations",
    String(message.conversation_id),
    { service },
  );
  const { data: conversation } = await service
    .from("admission_whatsapp_conversations")
    .select("id, assigned_counsellor_user_id, status")
    .eq("id", message.conversation_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!conversation) {
    throw new AppError("NOT_FOUND", "Conversation was not found.");
  }
  if (
    !ctx.canManageLeadOps &&
    conversation.assigned_counsellor_user_id !== ctx.session.user.id
  ) {
    throw new AppError("FORBIDDEN", "You can only open media on conversations assigned to you.");
  }

  const mime = (message.media_mime_type as string | null) ?? "application/octet-stream";
  if (!isAllowedWhatsAppMediaMime(mime) && mime !== "application/octet-stream") {
    throw new AppError("VALIDATION_ERROR", "Media type is not allowed for retrieval.");
  }

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  if (!enabled) {
    throw new AppError("VALIDATION_ERROR", "WhatsApp channel is disabled.");
  }
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  if (!accessToken) {
    throw new AppError("VALIDATION_ERROR", "WhatsApp media credentials are not configured.");
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const metaBase = `https://graph.facebook.com/${security.graphApiVersion}/${encodeURIComponent(String(message.media_id))}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WHATSAPP_GRAPH_REQUEST_TIMEOUT_MS);
  try {
    const metaRes = await fetchImpl(metaBase, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    if (!metaRes.ok) {
      logger.error("WhatsApp media metadata failed", { status: metaRes.status });
      throw new AppError("INTERNAL_ERROR", "Media metadata could not be loaded from Meta.");
    }
    const metaJson = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!metaJson.url || !metaJson.url.startsWith("https://")) {
      throw new AppError("VALIDATION_ERROR", "Media URL from Meta is unavailable or expired.");
    }
    const downloadRes = await fetchImpl(metaJson.url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    if (!downloadRes.ok) {
      throw new AppError("VALIDATION_ERROR", "Media download failed or the link expired.");
    }
    const contentType =
      downloadRes.headers.get("content-type") ||
      metaJson.mime_type ||
      mime ||
      "application/octet-stream";
    const normalized = (contentType.split(";")[0] ?? contentType).trim().toLowerCase();
    if (!isAllowedWhatsAppMediaMime(normalized) && !normalized.includes("octet-stream")) {
      throw new AppError("VALIDATION_ERROR", "Downloaded media type is not allowed.");
    }
    const bytes = await downloadRes.arrayBuffer();
    return {
      bytes,
      contentType,
      filename: (message.media_filename as string | null) ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}
