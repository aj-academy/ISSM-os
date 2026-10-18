import { MODULE_LABEL, isOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  auditActionLabel,
  categorizeAuditAction,
  categoryLabel,
  type AuditCategory,
} from "@/lib/super-admin/audit-catalogue";
import { isPlatformAuditAction } from "@/lib/super-admin/kpi-definitions";
import { moduleAccessLabel, platformRoleLabel } from "@/lib/super-admin/role-labels";

const SENSITIVE_KEY =
  /password|token|authorization|cookie|service_role|api[_-]?key|secret|refresh|session|access[_-]?token|credential|\botp\b/i;

export function sanitizeAuditRecord(
  value: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!value) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const child = sanitizeAuditRecord(nested as Record<string, unknown>);
      if (child && Object.keys(child).length > 0) cleaned[key] = child;
      continue;
    }
    cleaned[key] = nested;
  }
  return cleaned;
}

/** @deprecated Prefer auditActionLabel — kept for Phase 2 tests and call sites. */
export function platformAuditActionLabel(action: string): string {
  return auditActionLabel(action);
}

export function auditAreaFromRecord(input: {
  action: string;
  entityType: string;
  metadata?: Record<string, unknown> | null;
}): string {
  const moduleRaw = input.metadata?.module;
  const metadataModule = typeof moduleRaw === "string" ? moduleRaw : null;
  const category = categorizeAuditAction({
    action: input.action,
    entityType: input.entityType,
    metadataModule,
  });
  return categoryLabel(category);
}

export function auditCategoryFromRecord(input: {
  action: string;
  entityType: string;
  metadata?: Record<string, unknown> | null;
}): Exclude<AuditCategory, "ALL"> {
  const moduleRaw = input.metadata?.module;
  const metadataModule = typeof moduleRaw === "string" ? moduleRaw : null;
  return categorizeAuditAction({
    action: input.action,
    entityType: input.entityType,
    metadataModule,
  });
}

export function summarizePlatformAudit(input: {
  action: string;
  entityType: string;
  metadata?: Record<string, unknown> | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  targetName?: string | null;
}): string {
  const target = input.targetName?.trim() || "a record";
  const moduleRaw = input.metadata?.module;
  const moduleLabel =
    typeof moduleRaw === "string" && isOsModule(moduleRaw)
      ? moduleAccessLabel(moduleRaw as OsModule)
      : null;

  switch (input.action) {
    case "MODULE_ACCESS_GRANTED":
      return `Granted ${moduleLabel ?? "module"} access to ${target}.`;
    case "MODULE_ACCESS_REVOKED":
      return `Revoked ${moduleLabel ?? "module"} access from ${target}.`;
    case "MODULE_ADMIN_ASSIGNED":
      return `Assigned Module Admin for ${moduleLabel ?? "a module"} to ${target}.`;
    case "MODULE_ADMIN_REVOKED":
      return `Revoked Module Admin for ${moduleLabel ?? "a module"} from ${target}.`;
    case "USER_STATUS_CHANGED": {
      const afterStatus = typeof input.after?.status === "string" ? input.after.status : null;
      if (afterStatus === "ACTIVE") return `Activated ${target}.`;
      if (afterStatus === "INACTIVE") return `Deactivated ${target}.`;
      return `Changed status for ${target}.`;
    }
    case "PLATFORM_USER_INVITED":
      return `Invited ${target} to the platform.`;
    case "USER_CAMPUS_ASSIGNED":
      return `Assigned campus access for ${target}.`;
    case "USER_CAMPUS_REASSIGNED":
      return `Reassigned campus access for ${target}.`;
    case "USER_CAMPUS_ACCESS_CLOSED":
      return `Closed campus access for ${target}.`;
    case "CAMPUS_UPDATED":
      return `Updated campus ${target}.`;
    case "CAMPUS_STATUS_CHANGED": {
      const status = typeof input.after?.status === "string" ? input.after.status : null;
      return status
        ? `Changed campus status to ${status} for ${target}.`
        : `Changed campus status for ${target}.`;
    }
    default:
      return `${auditActionLabel(input.action)} — ${target}.`;
  }
}

/**
 * Prefer a human reference over a raw UUID.
 * Uses canonical metadata / before/after fields when present.
 */
export function resolveEntityLabel(input: {
  entityType: string;
  entityId: string | null;
  metadata?: Record<string, unknown> | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  resolvedName?: string | null;
}): string {
  const bags = [input.metadata, input.after, input.before].filter(Boolean) as Record<
    string,
    unknown
  >[];
  const preferKeys = [
    "lead_code",
    "application_code",
    "register_number",
    "student_code",
    "employee_id",
    "drive_code",
    "section_code",
    "code",
    "reference",
    "name",
  ];
  for (const bag of bags) {
    for (const key of preferKeys) {
      const value = bag[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  if (input.resolvedName?.trim()) return input.resolvedName.trim();
  if (input.entityType) {
    const typeLabel = input.entityType.replaceAll("_", " ");
    if (input.entityId && input.entityId.length >= 8) {
      return `${typeLabel} ${input.entityId.slice(0, 8)}…`;
    }
    return typeLabel;
  }
  return "—";
}

export function extractCampusIdFromAudit(input: {
  metadata?: Record<string, unknown> | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): string | null {
  for (const bag of [input.metadata, input.after, input.before]) {
    if (!bag) continue;
    const direct = bag.campus_id;
    if (typeof direct === "string" && direct.length > 0) return direct;
    const nested = bag.campus;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const id = (nested as Record<string, unknown>).id;
      if (typeof id === "string" && id.length > 0) return id;
    }
  }
  return null;
}

export function formatActorRole(role: string | null | undefined): string {
  if (!role) return "Role unavailable";
  return platformRoleLabel(role);
}

export function moduleLabelSafe(code: string | null | undefined): string {
  if (!code) return "—";
  if (isOsModule(code)) return MODULE_LABEL[code];
  return code;
}

export function moduleFromAudit(metadata: Record<string, unknown> | null | undefined): string | null {
  const moduleCode = metadata?.module;
  if (typeof moduleCode === "string" && isOsModule(moduleCode)) return moduleCode;
  return null;
}

/** Back-compat helper used by older tests. */
export function isKnownPlatformAudit(action: string): boolean {
  return isPlatformAuditAction(action);
}
