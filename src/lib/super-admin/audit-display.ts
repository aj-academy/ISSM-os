import { MODULE_LABEL, isOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  isPlatformAuditAction,
  type PlatformAuditAction,
} from "@/lib/super-admin/kpi-definitions";
import { moduleAccessLabel, platformRoleLabel } from "@/lib/super-admin/role-labels";

const SENSITIVE_KEY =
  /password|token|authorization|cookie|service_role|api[_-]?key|secret|refresh|session/i;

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

export function platformAuditActionLabel(action: string): string {
  switch (action) {
    case "MODULE_ACCESS_GRANTED":
      return "Module access granted";
    case "MODULE_ACCESS_REVOKED":
      return "Module access revoked";
    case "MODULE_ADMIN_ASSIGNED":
      return "Module Admin assigned";
    case "MODULE_ADMIN_REVOKED":
      return "Module Admin revoked";
    case "USER_STATUS_CHANGED":
      return "User status changed";
    case "PLATFORM_USER_INVITED":
      return "User invited";
    default:
      return action.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  }
}

export function auditAreaFromRecord(input: {
  action: string;
  entityType: string;
  metadata?: Record<string, unknown> | null;
}): "Platform" | "Academics" | "Admissions" | "Placements" {
  const moduleCode = input.metadata?.module;
  if (typeof moduleCode === "string" && isOsModule(moduleCode)) {
    return moduleCode === "ACADEMICS"
      ? "Academics"
      : moduleCode === "ADMISSIONS"
        ? "Admissions"
        : "Placements";
  }
  if (isPlatformAuditAction(input.action)) return "Platform";
  if (input.entityType.toLowerCase().includes("admission")) return "Admissions";
  if (input.entityType.toLowerCase().includes("placement")) return "Placements";
  if (input.entityType.toLowerCase().includes("academic")) return "Academics";
  return "Platform";
}

export function summarizePlatformAudit(input: {
  action: string;
  entityType: string;
  metadata?: Record<string, unknown> | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  targetName?: string | null;
}): string {
  const target = input.targetName?.trim() || "a user";
  const moduleRaw = input.metadata?.module;
  const moduleLabel =
    typeof moduleRaw === "string" && isOsModule(moduleRaw)
      ? moduleAccessLabel(moduleRaw as OsModule)
      : null;

  switch (input.action as PlatformAuditAction | string) {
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
    default:
      return `${platformAuditActionLabel(input.action)} for ${target}.`;
  }
}

export function formatActorRole(role: string | null | undefined): string {
  if (!role) return "—";
  return platformRoleLabel(role);
}

export function moduleLabelSafe(code: string | null | undefined): string {
  if (!code) return "—";
  if (isOsModule(code)) return MODULE_LABEL[code];
  return code;
}
