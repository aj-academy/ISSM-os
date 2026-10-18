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
  /password|token|authorization|cookie|service_role|api_key|secret|\botp\b|session/i;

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

function isTransientAuditFailure(code: string | undefined, message: string | undefined) {
  const normalized = `${code ?? ""} ${message ?? ""}`.toLowerCase();
  return (
    code === "AUDIT_THROW" ||
    code === "57014" ||
    code === "57P01" ||
    code === "400" ||
    /timeout|fetch failed|network|429|503|502|504/.test(normalized)
  );
}

type AuthAuditClient = {
  rpc: (
    fn: string,
    args: { p_action: "AUTH_LOGIN" | "AUTH_LOGOUT" },
  ) => PromiseLike<{ error: { code?: string; message?: string } | null }>;
};

export async function recordAuthAuditEvent(
  supabase: AuthAuditClient,
  action: "AUTH_LOGIN" | "AUTH_LOGOUT",
) {
  try {
    const { error } = await supabase.rpc("record_auth_audit", { p_action: action });
    if (!error) {
      return;
    }
    if (isTransientAuditFailure(error.code, error.message)) {
      const retry = await supabase.rpc("record_auth_audit", { p_action: action });
      if (!retry.error) {
        return;
      }
      logger.error("Failed to write auth audit log", {
        action,
        code: retry.error.code ?? "UNKNOWN",
        message: retry.error.message,
      });
      return;
    }
    logger.error("Failed to write auth audit log", {
      action,
      code: error.code ?? "UNKNOWN",
      message: error.message,
    });
  } catch {
    logger.error("Failed to write auth audit log", {
      action,
      code: "AUDIT_THROW",
    });
  }
}

export async function writeAuditLog(input: AuditWriteInput) {
  if (!isServiceRoleConfigured()) {
    logger.warn("Audit write skipped because service role is not configured", {
      action: input.action,
      entityType: input.entityType,
    });
    return;
  }

  const row = {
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
  };

  try {
    const supabase = createServiceRoleClient();
    let { error } = await supabase.from("audit_logs").insert(row);
    if (error && isTransientAuditFailure(error.code, error.message)) {
      ({ error } = await supabase.from("audit_logs").insert(row));
    }
    if (error) {
      logger.error("Failed to write audit log", {
        action: input.action,
        entityType: input.entityType,
        code: error.code ?? "UNKNOWN",
        message: error.message,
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
