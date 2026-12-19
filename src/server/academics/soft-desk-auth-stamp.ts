import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { CAMPUS_COOKIE } from "@/lib/campus/view-context";
import { resolveStoredDataClass } from "@/lib/identity/data-class";
import { buildSoftDeskAuthKey, type SoftDeskAuthStamp } from "@/lib/academics/soft-desk-page-cache";
import { resolveAuthSessionIdentity } from "@/server/auth/session-policy-cookies";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type SoftDeskStampOptions = {
  campusId?: string | null;
  role?: string | null;
  module?: string | null;
  dataClass?: string | null;
  sessionId?: string | null;
};

function computeRolesSignature(session: SessionUser, moduleCode: string): string {
  const globalSet = [...new Set(session.roles)].sort();
  const moduleSet = [
    ...new Set(
      (session.moduleRoles ?? [])
        .filter((r) => String(r.module).toUpperCase() === moduleCode)
        .map((r) => r.role),
    ),
  ].sort();
  const parts = [...globalSet, ...moduleSet.map((r) => `${moduleCode}.${r}`)];
  return parts.join(",") || "none";
}

function resolvePrimaryRole(session: SessionUser, overrideRole?: string | null): string {
  return (
    overrideRole ??
    session.roles.find((code) =>
      ["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN", "FACULTY_COORDINATOR", "FACULTY", "STUDENT"].includes(
        code,
      ),
    ) ??
    session.roles[0] ??
    "UNKNOWN"
  );
}

/**
 * Synchronous server-stamped SoftDesk auth identity.
 * Prefer `resolveSoftDeskAuthStamp` on server pages so `sessionId`, `campusId`,
 * `rolesSignature`, and `dataClass` are all live-bound.
 */
export function softDeskAuthStampFromSession(
  session: SessionUser,
  options?: SoftDeskStampOptions,
): SoftDeskAuthStamp & { authKey: string } {
  const moduleCode = String(options?.module ?? "ACADEMICS").toUpperCase();
  const campusId =
    options?.campusId ??
    (session.activeCampusIds?.length === 1
      ? session.activeCampusIds[0]
      : session.activeCampusIds && session.activeCampusIds.length > 1
        ? session.activeCampusIds.slice().sort().join(",")
        : null) ??
    "multi-or-unset";
  const role = resolvePrimaryRole(session, options?.role);
  const stamp: SoftDeskAuthStamp = {
    userId: session.user.id,
    sessionId: options?.sessionId ?? "nosess",
    institutionId: session.user.institution_id,
    campusId,
    role,
    rolesSignature: computeRolesSignature(session, moduleCode),
    module: moduleCode,
    dataClass: options?.dataClass ?? "UNKNOWN",
  };
  return { ...stamp, authKey: buildSoftDeskAuthKey(stamp) };
}

const loadRequestSoftDeskActorMeta = cache(
  async (userId: string, needDataClassQuery: boolean) => {
    let cookieCampusId: string | null = null;
    try {
      const store = await cookies();
      cookieCampusId = store.get(CAMPUS_COOKIE)?.value?.trim() || null;
    } catch {
      cookieCampusId = null;
    }

    let sessionId = "nosess";
    let dataClass = "UNKNOWN";
    try {
      const supabase = await createAuthenticatedServerClient();
      const [identityRes, userRes] = await Promise.all([
        resolveAuthSessionIdentity(supabase).catch(() => null),
        needDataClassQuery
          ? supabase.from("users").select("data_class").eq("id", userId).maybeSingle()
          : Promise.resolve(null),
      ]);
      if (identityRes?.sessionId) {
        sessionId = identityRes.sessionId;
      }
      if (userRes && !userRes.error && userRes.data) {
        dataClass = resolveStoredDataClass((userRes.data as { data_class?: string | null }).data_class);
      }
    } catch {
      // Non-fatal fallback in unit tests or unconfigured environments.
    }

    return { cookieCampusId, sessionId, dataClass };
  },
);

/**
 * Full server-stamped SoftDesk auth identity binding user, auth session_id,
 * institution, active/selected campus, role+rolesSignature, module, and REAL/TEST dataClass.
 * Does not replace getUser/RLS on subsequent fetches.
 */
export async function resolveSoftDeskAuthStamp(
  session: SessionUser,
  options?: SoftDeskStampOptions,
): Promise<SoftDeskAuthStamp & { authKey: string }> {
  const sessionDataClass =
    session.dataClass && session.dataClass !== "UNKNOWN" ? session.dataClass : null;
  const needDataClassQuery = !options?.dataClass && !sessionDataClass;
  const meta = await loadRequestSoftDeskActorMeta(session.user.id, needDataClassQuery);
  let campusId = options?.campusId ?? null;
  if (!campusId) {
    if (session.activeCampusIds?.length === 1) {
      campusId = session.activeCampusIds[0];
    } else if (session.activeCampusIds && session.activeCampusIds.length > 1) {
      campusId =
        meta.cookieCampusId && session.activeCampusIds.includes(meta.cookieCampusId)
          ? meta.cookieCampusId
          : session.activeCampusIds.slice().sort().join(",");
    } else {
      campusId = meta.cookieCampusId || "all-or-unset";
    }
  }

  return softDeskAuthStampFromSession(session, {
    ...options,
    campusId,
    sessionId: options?.sessionId ?? meta.sessionId,
    dataClass: options?.dataClass ?? sessionDataClass ?? meta.dataClass,
  });
}
