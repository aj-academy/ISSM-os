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
import { safeReturnPath } from "@/lib/modules/paths";
import {
  listActiveAdmissionsStaffRolesForUser,
  userHasRequestedModuleRole,
} from "@/server/authz/login-role";
import { listAuthorizedModules } from "@/server/authz/modules";
import type { SessionUser } from "@/server/authz/require-user";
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
export async function resolveUserLandingDestinations(session: SessionUser): Promise<{
  isGlobalSuperAdmin: boolean;
  authorizedModules: OsModule[];
  destinations: LandingDestination[];
}> {
  const isGlobalSuperAdmin = isGlobalSuperAdminRole(session.roles);
  const authorizedModules = isGlobalSuperAdmin
    ? [...OS_MODULES]
    : await listAuthorizedModules(session.user.id);
  const destinations = await resolveDestinations(session, authorizedModules, null);
  return { isGlobalSuperAdmin, authorizedModules, destinations };
}

export async function resolvePostLoginLanding(
  input: ResolvePostLoginLandingInput,
): Promise<PostLoginLandingDecision> {
  const nextPath = safeReturnPath(String(input.nextRaw || "")) || null;
  const entryModule = input.entryModule ?? "SMART";
  if (isGlobalSuperAdminRole(input.session.roles)) {
    return decidePostLoginLanding({
      isGlobalSuperAdmin: true,
      authorizedModules: [...OS_MODULES],
      destinations: [],
      nextPath,
      entryModule,
    });
  }
  const isGlobalSuperAdmin = false;
  const authorizedModules = await listAuthorizedModules(input.session.user.id);
  const preferModule =
    entryModule === "ACADEMICS" ||
    entryModule === "ADMISSIONS" ||
    entryModule === "PLACEMENTS"
      ? entryModule
      : null;
  const destinations = await resolveDestinations(
    input.session,
    authorizedModules,
    preferModule,
  );

  return decidePostLoginLanding({
    isGlobalSuperAdmin,
    authorizedModules,
    destinations,
    nextPath,
    entryModule,
  });
}

async function resolveDestinations(
  session: SessionUser,
  authorizedModules: OsModule[],
  preferModule?: OsModule | null,
): Promise<LandingDestination[]> {
  const destinations: LandingDestination[] = [];
  // Academics (or other single-module) entry: only probe that module's roles.
  const modulesToProbe =
    preferModule && authorizedModules.includes(preferModule)
      ? ([preferModule] as OsModule[])
      : OS_MODULES.filter((moduleCode) => authorizedModules.includes(moduleCode));

  for (const moduleCode of modulesToProbe) {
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

  // Admissions: one membership select (cached) instead of per-role maybeSingle probes.
  if (moduleCode === "ADMISSIONS") {
    for (const option of loginRolesForModule(moduleCode)) {
      if (option.code === "MODULE_ADMIN") {
        if (await userHasRequestedModuleRole(session, moduleCode, option.code)) {
          held.add(option.code);
        }
      }
    }
    for (const role of await listActiveAdmissionsStaffRolesForUser(session.user.id)) {
      held.add(role);
    }
    return held;
  }

  for (const option of loginRolesForModule(moduleCode)) {
    if (await userHasRequestedModuleRole(session, moduleCode, option.code)) {
      held.add(option.code);
    }
  }

  return held;
}

/** Test helper: expose role pick without DB. */
export function bestRoleFromHeld(
  moduleCode: OsModule,
  held: LoginRoleCode[],
): LoginRoleCode | null {
  return pickBestLoginRole(moduleCode, new Set(held));
}
