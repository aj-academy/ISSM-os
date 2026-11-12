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
  const entryModule = input.entryModule ?? "SMART";
  const isGsa = isGlobalSuperAdminRole(input.session.roles);
  const authorizedModules = isGsa
    ? [...OS_MODULES]
    : await listAuthorizedModules(input.session.user.id);

  const destinations = await resolveDestinations(
    input.session,
    authorizedModules,
    entryModule,
  );
  const nextPath = safeAppPath(String(input.nextRaw || ""), "") || null;

  return decidePostLoginLanding({
    isGlobalSuperAdmin: isGsa,
    authorizedModules,
    destinations,
    nextPath,
    entryModule,
  });
}

async function resolveDestinations(
  session: SessionUser,
  authorizedModules: OsModule[],
  entryModule: OsModule | "GLOBAL" | "SMART" | null,
): Promise<LandingDestination[]> {
  let modules = OS_MODULES.filter((moduleCode) => authorizedModules.includes(moduleCode));
  // Module login pages only need that module's destination; deep-links use
  // authorizedModules without expanding every other module's role probes.
  if (entryModule && entryModule !== "SMART" && entryModule !== "GLOBAL") {
    modules = modules.filter((moduleCode) => moduleCode === entryModule);
  }
  const resolved = await Promise.all(
    modules.map(async (moduleCode) => {
      const held = await collectHeldLoginRoles(session, moduleCode);
      const best = pickBestLoginRole(moduleCode, held);
      return best ? destinationForModuleRole(moduleCode, best) : null;
    }),
  );
  return resolved.filter((row): row is LandingDestination => row != null);
}

async function collectHeldLoginRoles(
  session: SessionUser,
  moduleCode: OsModule,
): Promise<Set<string>> {
  const held = new Set<string>();

  if (moduleCode === "ADMISSIONS") {
    // Membership + MODULE_ADMIN grant in parallel (MODULE_ADMIN is grant-backed).
    const [staffRoles, isModuleAdmin] = await Promise.all([
      listActiveAdmissionsStaffRoles(session.user.id),
      userHasRequestedModuleRole(session, "ADMISSIONS", "MODULE_ADMIN"),
    ]);
    for (const role of staffRoles) {
      held.add(role);
    }
    if (isModuleAdmin) {
      held.add("MODULE_ADMIN");
    }
    return held;
  }

  await Promise.all(
    loginRolesForModule(moduleCode).map(async (option) => {
      if (await userHasRequestedModuleRole(session, moduleCode, option.code)) {
        held.add(option.code);
      }
    }),
  );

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
