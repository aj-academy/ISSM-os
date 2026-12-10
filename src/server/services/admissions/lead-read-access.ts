import "server-only";

import { cache } from "react";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";

export const requireLeadReadSession = cache(async (actorUserId?: string | null) => {
  if (!actorUserId) throw new AppError("UNAUTHENTICATED");

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || claims?.sub !== actorUserId || claims.role !== "authenticated") {
    throw new AppError("UNAUTHENTICATED");
  }
  return { supabase, actorUserId };
});

// Use the same institution, reader, and manager checks as Production's
// admission_leads_select_reader. Every non-manager is assignment-scoped.
// Request-local cache lets the desk, queue counts, and trends share the lookups.
// Do not keep a process-wide copy: a later call must still deny a reader who lost access.
export const loadServiceLeadReadAccess = cache(
  async (institutionId: string, expectedActorUserId?: string | null) => {
    const { supabase: authenticated, actorUserId } = await requireLeadReadSession(expectedActorUserId);
    const [institution, reader, manager, dataClass] = await Promise.all([
      authenticated.rpc("current_app_user_institution_id"),
      authenticated.rpc("is_admissions_leads_reader"),
      authenticated.rpc("is_admissions_lead_ops_manager"),
      authenticated.rpc("current_app_user_data_class"),
    ]);
    const failed = [institution, reader, manager, dataClass].find((result) => result.error);
    if (failed) {
      logger.warn("Lead read authorization lookup failed", { code: failed.error?.code });
      throw new AppError("INTERNAL_ERROR", "Unable to verify lead access.");
    }
    if (reader.data !== true || !institutionId || institution.data !== institutionId) {
      throw new AppError("FORBIDDEN", "You do not have access to these leads.");
    }

    const kind = dataClass.data;
    if (typeof manager.data !== "boolean" || (kind !== "REAL" && kind !== "TEST" && kind !== "UNKNOWN")) {
      throw new AppError("INTERNAL_ERROR", "Unable to verify lead access.");
    }

    // Production's operational_scope_visible permits NULL for non-TEST actors.
    // REAL and TEST actors need membership in a same-kind scope in their institution.
    // UNKNOWN actors may see any REAL scope in their institution.
    const supabase = createServiceRoleClient();
    const scopes = supabase.from("data_scopes");
    const selectOptions = { count: "exact" as const };
    const query = kind === "UNKNOWN"
      ? scopes.select("id", selectOptions)
      : scopes
          .select("id, data_scope_memberships!inner(user_id)", selectOptions)
          .eq("data_scope_memberships.user_id", actorUserId);
    const { data, error, count } = await query
      .eq("institution_id", institutionId)
      .eq("kind", kind === "TEST" ? "TEST" : "REAL");
    if (error || !Array.isArray(data) || count !== data.length) {
      logger.warn("Lead read scope lookup failed", { code: error?.code });
      throw new AppError("INTERNAL_ERROR", "Unable to verify lead data scope.");
    }

    const scopeIds = data.map((row) => row.id as unknown);
    if (!scopeIds.every((id): id is string =>
      typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    )) {
      throw new AppError("INTERNAL_ERROR", "Unable to verify lead data scope.");
    }
    return {
      supabase,
      authenticated,
      assignedToUserId: manager.data ? null : actorUserId,
      scopeIds,
      includeUnscoped: kind !== "TEST",
      empty: kind === "TEST" && scopeIds.length === 0,
    };
  },
);

type LeadReadAccess = Awaited<ReturnType<typeof loadServiceLeadReadAccess>>;

export function applyLeadReadAccess<T extends {
  eq(column: string, value: string): T;
  in(column: string, values: string[]): T;
  is(column: string, value: null): T;
  or(filters: string): T;
}>(query: T, access: LeadReadAccess): T {
  const scoped = access.assignedToUserId
    ? query.eq("assigned_to_user_id", access.assignedToUserId)
    : query;
  if (!access.includeUnscoped) return scoped.in("scope_id", access.scopeIds);
  if (access.scopeIds.length === 0) return scoped.is("scope_id", null);
  return scoped.or(`scope_id.is.null,scope_id.in.(${access.scopeIds.join(",")})`);
}
