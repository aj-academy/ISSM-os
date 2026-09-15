import "server-only";

import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isServiceRoleConfigured } from "@/lib/env/server";
import type { RoleCode } from "@/types/roles";

export type AuditWriteInput = {
  institutionId: string;
  actorUserId?: string | null;
  actorRole?: RoleCode | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
};

const FORBIDDEN_AUDIT_KEYS =
  /password|token|authorization|cookie|service_role|api_key|secret/i;

function stripSecrets(value: Record<string, unknown> | null | undefined) {
  if (!value) {
    return null;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_AUDIT_KEYS.test(key)) {
      continue;
    }
    cleaned[key] = nested;
  }
  return cleaned;
}

export async function writeAuditLog(input: AuditWriteInput) {
  if (!isServiceRoleConfigured()) {
    logger.warn("Audit write skipped because service role is not configured", {
      action: input.action,
      entityType: input.entityType,
    });
    return;
  }

  const supabase = createServiceRoleClient();
  try {
    const insert = supabase.from("audit_logs").insert({
      institution_id: input.institutionId,
      actor_user_id: input.actorUserId ?? null,
      actor_role: input.actorRole ?? null,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      before_json: stripSecrets(input.before),
      after_json: stripSecrets(input.after),
      reason: input.reason ?? null,
      request_id: input.requestId ?? null,
      metadata: stripSecrets(input.metadata) ?? {},
    });
    const timeout = new Promise<{ error: { code: string } }>((resolve) => {
      setTimeout(() => resolve({ error: { code: "AUDIT_TIMEOUT" } }), 1500);
    });
    const { error } = await Promise.race([insert, timeout]);

    if (error) {
      logger.error("Failed to write audit log", {
        action: input.action,
        entityType: input.entityType,
        code: error.code,
      });
    }
  } catch {
    logger.error("Failed to write audit log", {
      action: input.action,
      entityType: input.entityType,
      code: "AUDIT_THROW",
    });
  }
}
