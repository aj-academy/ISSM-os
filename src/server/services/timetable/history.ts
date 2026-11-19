import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { filterAuditLogsByDataClass, resolveInstitutionalUserScopeOptions } from "@/server/identity/user-scope";
import { isServiceRoleConfigured } from "@/lib/env/server";

export type TimetableHistoryItem = {
  id: string;
  action: string;
  summary: string;
  actorLabel: string;
  at: string;
};

function summarize(action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  if (action === "TIMETABLE_CREATED") return "Created";
  if (action === "TIMETABLE_ARCHIVED") return "Cancelled / archived";
  if (action === "TIMETABLE_PUBLISHED") return "Published";
  if (action === "TIMETABLE_UPDATED") {
    const parts: string[] = [];
    if (before?.start_time !== after?.start_time || before?.end_time !== after?.end_time) {
      parts.push(
        `Time changed ${String(before?.start_time ?? "").slice(0, 5)}–${String(before?.end_time ?? "").slice(0, 5)} → ${String(after?.start_time ?? "").slice(0, 5)}–${String(after?.end_time ?? "").slice(0, 5)}`,
      );
    }
    if (before?.faculty_assignment_id !== after?.faculty_assignment_id) {
      parts.push("Faculty / subject mapping changed");
    }
    if (before?.day_of_week !== after?.day_of_week) {
      parts.push("Day changed");
    }
    return parts.length > 0 ? parts.join("; ") : "Updated";
  }
  return action.replaceAll("_", " ");
}

export async function listTimetableEntryHistory(entryId: string): Promise<TimetableHistoryItem[]> {
  const session = await requireActiveUser();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "History is temporarily unavailable.");
  }
  const auth = await createAuthenticatedServerClient();
  const { data: entry } = await auth
    .from("timetable_entries")
    .select("id, institution_id")
    .eq("id", entryId)
    .maybeSingle();
  if (!entry || entry.institution_id !== session.user.institution_id) {
    throw new AppError("NOT_FOUND", "Class was not found.");
  }

  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("audit_logs")
    .select("id, action, actor_user_id, entity_type, entity_id, before, after, created_at")
    .eq("institution_id", session.user.institution_id)
    .eq("entity_type", "TIMETABLE_ENTRY")
    .eq("entity_id", entryId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    logger.error("Timetable history load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "History could not be loaded.");
  }

  const userScopeOpts = await resolveInstitutionalUserScopeOptions(
    auth,
    session.user.institution_id,
    session.user.id,
  );
  const visibleLogs = await filterAuditLogsByDataClass(
    auth,
    (data ?? []) as Array<{
      id: string;
      action: string;
      actor_user_id: string | null;
      entity_type?: string | null;
      entity_id?: string | null;
      before: unknown;
      after: unknown;
      created_at: string;
    }>,
    session.user.id,
    userScopeOpts,
  );

  const actorIds = [...new Set(visibleLogs.map((row) => row.actor_user_id).filter(Boolean))];
  const actors = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: users } = await service.from("users").select("id, full_name, email").in("id", actorIds);
    for (const user of users ?? []) {
      actors.set(user.id, user.full_name || user.email || "Staff");
    }
  }

  return visibleLogs.map((row) => ({
    id: row.id,
    action: row.action,
    summary: summarize(
      row.action,
      (row.before as Record<string, unknown> | null) ?? null,
      (row.after as Record<string, unknown> | null) ?? null,
    ),
    actorLabel: row.actor_user_id ? actors.get(row.actor_user_id) ?? "Staff" : "System",
    at: row.created_at,
  }));
}
