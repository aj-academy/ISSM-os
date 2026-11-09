import "server-only";

import {
  decidePostLoginLanding,
  destinationForModuleRole,
  pickBestLoginRole,
  type LandingDestination,
  type PostLoginLandingDecision,
} from "@/lib/auth/post-login-landing";
import type { LoginRoleCode } from "@/lib/auth/login-roles";
import { loginRolesForModule } from "@/lib/auth/login-roles";
import type { OsModule } from "@/lib/modules/catalog";
import { OS_MODULES } from "@/lib/modules/catalog";
import { safeAppPath } from "@/lib/modules/paths";
import { userHasRequestedModuleRole } from "@/server/authz/login-role";
import { listAuthorizedModules } from "@/server/authz/modules";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { ADMISSIONS_STAFF_ROLES, type AdmissionsStaffRole } from "@/types/admissions";
import { isGlobalSuperAdminRole } from "@/types/roles";

export type ResolvePostLoginLandingInput = {
  session: SessionUser;
  nextRaw?: string | null;
  /** Login page hint only — never treated as a grant. */
  entryModule?: OsModule | "GLOBAL" | "SMART" | null;
};

/**
 * Server-side post-login landing resolver.
 * Uses live grants only; never trusts browser-submitted roles.
 */
export async function resolvePostLoginLanding(
  input: ResolvePostLoginLandingInput,
): Promise<PostLoginLandingDecision> {
  const isGsa = isGlobalSuperAdminRole(input.session.roles);
  const authorizedModules = isGsa
    ? [...OS_MODULES]
    : await listAuthorizedModules(input.session.user.id);

  const destinations = await resolveDestinations(input.session, authorizedModules);
  const nextPath = safeAppPath(String(input.nextRaw || ""), "") || null;

  return decidePostLoginLanding({
    isGlobalSuperAdmin: isGsa,
    authorizedModules,
    destinations,
    nextPath,
    entryModule: input.entryModule ?? "SMART",
  });
}

async function resolveDestinations(
  session: SessionUser,
  authorizedModules: OsModule[],
): Promise<LandingDestination[]> {
  const destinations: LandingDestination[] = [];

  for (const moduleCode of OS_MODULES) {
    if (!authorizedModules.includes(moduleCode)) continue;

    const held = await collectHeldLoginRoles(session, moduleCode);
    const best = pickBestLoginRole(moduleCode, held);
    if (!best) continue;
    destinations.push(destinationForModuleRole(moduleCode, best));
  }

  return destinations;
}

async function collectHeldLoginRoles(
  session: SessionUser,
  moduleCode: OsModule,
): Promise<Set<string>> {
  const held = new Set<string>();

  for (const option of loginRolesForModule(moduleCode)) {
    if (await userHasRequestedModuleRole(session, moduleCode, option.code)) {
      held.add(option.code);
    }
  }

  // Admissions operational roles are membership-backed; ensure ACTIVE memberships
  // are considered even when the login catalogue order differs.
  if (moduleCode === "ADMISSIONS") {
    for (const role of await listActiveAdmissionsStaffRoles(session.user.id)) {
      held.add(role);
    }
  }

  return held;
}

async function listActiveAdmissionsStaffRoles(
  userId: string,
): Promise<AdmissionsStaffRole[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select("role_code")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");

  if (error || !data) return [];

  const allowed = new Set<string>(ADMISSIONS_STAFF_ROLES);
  const roles: AdmissionsStaffRole[] = [];
  for (const row of data) {
    const code = String(row.role_code ?? "");
    if (allowed.has(code)) {
      roles.push(code as AdmissionsStaffRole);
    }
  }
  return roles;
}

/** Test helper: expose role pick without DB. */
export function bestRoleFromHeld(
  moduleCode: OsModule,
  held: LoginRoleCode[],
): LoginRoleCode | null {
  return pickBestLoginRole(moduleCode, new Set(held));
}
