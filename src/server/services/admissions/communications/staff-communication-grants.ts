import "server-only";

import { canManageAdmissionsLeadOps } from "@/lib/admissions/access";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  applyStaffCommunicationOverrides,
  assertStaffCommunicationGrantChange,
  capabilityFlag,
  isStudentCommunicationCapability,
  pendingStudentEmailCancelMode,
  resolveStudentCommunicationCapabilities,
  type StudentCommunicationCapabilities,
  type StudentCommunicationCapability,
} from "@/lib/admissions/student-communication-permissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadStaffCommunicationOverrides } from "@/server/services/admissions/communications/staff-communication-overrides";
import { ADMISSIONS_STAFF_ROLE_LABELS, type AdmissionsStaffRole } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export type StaffCommunicationPermissionRow = {
  userId: string;
  fullName: string;
  email: string;
  roleCode: AdmissionsStaffRole;
  roleLabel: string;
  status: string;
  campusName: string;
  active: boolean;
  roleDefaults: StudentCommunicationCapabilities;
  overrides: { capability: StudentCommunicationCapability; allowed: boolean }[];
  effective: StudentCommunicationCapabilities;
};

export type CommunicationGrantChangeResult = {
  cancelled: number;
  processing: number;
  providerAccepted: number;
};

const EDITABLE = new Set<StudentCommunicationCapability>([
  "view_history",
  "send_individual",
  "use_templates",
  "write_custom",
  "schedule",
  "cancel_scheduled",
  "send_selected_group",
  "run_bulk",
  "manage_templates",
]);

function sanitizeSearch(raw: string) {
  return raw.replace(/[%_,]/g, " ").trim().slice(0, 80);
}

export async function listStaffCommunicationPermissions(search: string): Promise<{
  rows: StaffCommunicationPermissionRow[];
  history: { id: string; action: string; createdAt: string; summary: string }[];
}> {
  const ctx = await requireAdmissionsUser();
  if (!ctx.studentCommunication.canManageCommunicationPermissions) {
    throw new AppError("FORBIDDEN", "You do not have permission to manage communication grants.");
  }
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  let request = service
    .from("admissions_staff_memberships")
    .select(
      "user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner(full_name, email, status)",
    )
    .eq("institution_id", institutionId)
    .order("status", { ascending: true })
    .limit(80);
  const term = sanitizeSearch(search);
  if (term) {
    request = request.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`, {
      referencedTable: "users",
    });
  }
  const { data, error } = await request;
  if (error) {
    logger.error("listStaffCommunicationPermissions failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const memberships = data ?? [];
  const userIds = memberships.map((row) => String(row.user_id));
  const campusByUser = new Map<string, string>();
  const overridesByUser = new Map<string, { capability: StudentCommunicationCapability; allowed: boolean }[]>();
  if (userIds.length > 0) {
    const { data: campuses } = await service
      .from("user_campus_access")
      .select("user_id, campuses!inner(name, code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", userIds);
    for (const row of campuses ?? []) {
      const campus = Array.isArray(row.campuses) ? row.campuses[0] : row.campuses;
      const name = String(campus?.name ?? campus?.code ?? "Campus");
      campusByUser.set(String(row.user_id), name);
    }
    const { data: overrides, error: overrideError } = await service
      .from("admission_staff_communication_overrides")
      .select("staff_user_id, capability, allowed")
      .eq("institution_id", institutionId)
      .in("staff_user_id", userIds);
    if (overrideError && overrideError.code !== "42P01" && overrideError.code !== "PGRST205") {
      logger.error("list communication overrides failed", { code: overrideError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of overrides ?? []) {
      const capability = String(row.capability ?? "");
      if (!isStudentCommunicationCapability(capability)) continue;
      const key = String(row.staff_user_id);
      const list = overridesByUser.get(key) ?? [];
      list.push({ capability, allowed: row.allowed === true });
      overridesByUser.set(key, list);
    }
  }

  const rows: StaffCommunicationPermissionRow[] = memberships.map((row) => {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    const roleCode = String(row.role_code) as AdmissionsStaffRole;
    const leadOps = canManageAdmissionsLeadOps([], true, [], roleCode);
    const overrides = overridesByUser.get(String(row.user_id)) ?? [];
    return {
      userId: String(row.user_id),
      fullName: String(user?.full_name ?? "Staff member"),
      email: String(user?.email ?? ""),
      roleCode,
      roleLabel: ADMISSIONS_STAFF_ROLE_LABELS[roleCode] ?? roleCode,
      status: String(row.status ?? ""),
      campusName: campusByUser.get(String(row.user_id)) ?? "No active campus",
      active: row.status === "ACTIVE" && user?.status === "ACTIVE",
      roleDefaults: resolveStudentCommunicationCapabilities({ canManageLeadOps: leadOps }),
      overrides,
      effective: resolveStudentCommunicationCapabilities({
        canManageLeadOps: leadOps,
        overrides,
      }),
    };
  });

  const { data: audits } = await service
    .from("audit_logs")
    .select("id, action, created_at, before_json, after_json, entity_id")
    .eq("institution_id", institutionId)
    .eq("action", "COMMUNICATION_GRANT_CHANGED")
    .order("created_at", { ascending: false })
    .limit(12);

  const history = (audits ?? []).map((row) => {
    const after = (row.after_json ?? {}) as { capability?: string; allowed?: boolean; cancelled?: number };
    const summary = after.capability
      ? `${after.capability} ${after.allowed ? "allowed" : "denied"}${
          typeof after.cancelled === "number" && after.cancelled > 0
            ? `, ${after.cancelled} pending cancelled`
            : ""
        }`
      : "Permission change";
    return {
      id: String(row.id),
      action: String(row.action),
      createdAt: String(row.created_at ?? ""),
      summary,
    };
  });

  return { rows, history };
}

export async function setStaffCommunicationOverride(input: {
  staffUserId: string;
  capability: string;
  allowed: boolean;
  confirmed: boolean;
}): Promise<CommunicationGrantChangeResult> {
  const ctx = await requireAdmissionsUser();
  if (!input.confirmed) {
    throw new AppError("VALIDATION_ERROR", "Confirm the permission change before saving.", {
      fieldErrors: { confirm: "Confirmation is required." },
    });
  }
  if (!isStudentCommunicationCapability(input.capability)) {
    throw new AppError("VALIDATION_ERROR", "Unknown communication capability.");
  }
  if (input.capability === "manage_grants") {
    throw new AppError("FORBIDDEN", "Grant management follows the Admissions role and cannot be toggled here.");
  }
  if (!EDITABLE.has(input.capability)) {
    throw new AppError("VALIDATION_ERROR", "That capability cannot be changed from this screen.");
  }
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const { data: membership } = await service
    .from("admissions_staff_memberships")
    .select("user_id, role_code, status, institution_id")
    .eq("institution_id", institutionId)
    .eq("user_id", input.staffUserId)
    .maybeSingle();
  if (!membership || membership.institution_id !== institutionId) {
    throw new AppError("NOT_FOUND", "Staff member was not found in this institution.");
  }
  const targetLeadOps = canManageAdmissionsLeadOps([], true, [], String(membership.role_code));
  assertStaffCommunicationGrantChange({
    actorUserId: ctx.session.user.id,
    targetUserId: input.staffUserId,
    actorCanManageGrants: ctx.studentCommunication.canManageCommunicationPermissions,
    capability: input.capability,
    allowed: input.allowed,
    targetRoleCanManageGrants: targetLeadOps,
  });

  const beforeOverrides = await loadStaffCommunicationOverrides(institutionId, input.staffUserId);
  const before = resolveStudentCommunicationCapabilities({
    canManageLeadOps: targetLeadOps,
    overrides: beforeOverrides,
  });
  const nextOverrides = beforeOverrides.filter((row) => row.capability !== input.capability);
  nextOverrides.push({ capability: input.capability, allowed: input.allowed });
  const after = applyStaffCommunicationOverrides(
    resolveStudentCommunicationCapabilities({ canManageLeadOps: targetLeadOps }),
    nextOverrides,
  );
  const cancelMode = pendingStudentEmailCancelMode(before, after);
  const { data, error } = await service.rpc("admissions_apply_staff_communication_override", {
    p_institution_id: institutionId,
    p_staff_user_id: input.staffUserId,
    p_capability: input.capability,
    p_allowed: input.allowed,
    p_updated_by: ctx.session.user.id,
    p_cancel_mode: cancelMode,
  });
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202" || error.code === "42P01") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Communication permissions are unavailable until the grants migration is applied on this database.",
      );
    }
    logger.error("setStaffCommunicationOverride failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const payload = (data ?? {}) as { cancelled?: number; processing?: number; provider_accepted?: number };
  const result = {
    cancelled: Number(payload.cancelled ?? 0),
    processing: Number(payload.processing ?? 0),
    providerAccepted: Number(payload.provider_accepted ?? 0),
  };
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COMMUNICATION_GRANT_CHANGED",
    entityType: "ADMISSION_STAFF_COMMUNICATION_GRANT",
    entityId: input.staffUserId,
    before: {
      capability: input.capability,
      allowed: before[capabilityFlag(input.capability)] === true,
    },
    after: {
      capability: input.capability,
      allowed: input.allowed,
      cancelled: result.cancelled,
      processing: result.processing,
      provider_accepted: result.providerAccepted,
    },
  });
  return result;
}
