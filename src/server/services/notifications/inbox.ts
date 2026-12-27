import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { isUuid } from "@/lib/ids/uuid";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { NotificationImportance, NotificationItem } from "@/types/notifications";
import { isGlobalSuperAdminRole, isModuleAdminRole, ROLE_HOME, type RoleCode } from "@/types/roles";
import { rewriteLegacyAcademicPath } from "@/lib/modules/paths";

export function notificationsPathForRoles(roles: RoleCode[]) {
  if (isGlobalSuperAdminRole(roles) || isModuleAdminRole(roles)) {
    return "/academics/admin/notifications";
  }
  if (roles.includes("FACULTY_COORDINATOR")) return "/academics/coordinator/notifications";
  if (roles.includes("FACULTY")) return "/academics/faculty/notifications";
  if (roles.includes("STUDENT")) return "/academics/student/notifications";
  return ROLE_HOME.STUDENT;
}

export async function countOwnUnreadNotifications() {
  if (!isPublicSupabaseConfigured()) {
    return 0;
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", session.user.id)
    .is("read_at", null);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

export async function listOwnNotifications(): Promise<NotificationItem[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, body_text, cta_path, importance, read_at, created_at")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    bodyText: row.body_text,
    ctaPath: rewriteLegacyAcademicPath(row.cta_path ?? "") || row.cta_path,
    importance: row.importance as NotificationImportance,
    readAt: row.read_at,
    createdAt: row.created_at,
  }));
}

export async function markOwnNotificationRead(id: string) {
  if (!isUuid(id)) {
    throw new AppError("VALIDATION_ERROR", "Invalid notification identifier.");
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", session.user.id)
    .is("read_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return Boolean(data);
}

export async function markAllOwnNotificationsRead() {
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", session.user.id)
    .is("read_at", null);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
}
