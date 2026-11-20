import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import {
  loginRolesForModule,
  workspaceForModuleRole,
  type LoginRoleCode,
} from "@/lib/auth/login-roles";
import {
  isGlobalSuperAdminPath,
  isVendorAppPath,
  MODULE_SELECT_PATH,
  moduleFromPathname,
  safeReturnPath,
} from "@/lib/modules/paths";

const RESUME_UNAVAILABLE_NOTICE = "resume-unavailable";

function withResumeUnavailableNotice(path: string) {
  const [pathname, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  params.set("notice", RESUME_UNAVAILABLE_NOTICE);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export type LandingDestination = {
  module: OsModule;
  role: LoginRoleCode;
  path: string;
};

export type PostLoginLandingDecision =
  | { kind: "redirect"; path: string; reason: string }
  | { kind: "deny"; message: string; reason: string };

export type PostLoginLandingFacts = {
  isGlobalSuperAdmin: boolean;
  /** Active OS modules the user may enter (already authorized server-side). */
  authorizedModules: OsModule[];
  /** Highest-priority role workspace per authorized module. */
  destinations: LandingDestination[];
  /** Optional deep-link candidate (already passed through safeAppPath). */
  nextPath: string | null;
  /**
   * Login page hint only — never an authorization grant.
   * SMART = unified login; GLOBAL = GSA login page; OS module = module login page.
   */
  entryModule: OsModule | "GLOBAL" | "SMART" | null;
};

/**
 * Deterministic post-login redirect policy (pure).
 * Authorization facts must already be verified by the caller.
 */
export function decidePostLoginLanding(
  facts: PostLoginLandingFacts,
): PostLoginLandingDecision {
  return assertNotLegacyGateway(resolvePostLoginLanding(facts));
}

function resolvePostLoginLanding(
  facts: PostLoginLandingFacts,
): PostLoginLandingDecision {
  const nextPath = facts.nextPath ? safeReturnPath(facts.nextPath) || null : null;
  const hadUnauthorizedNext =
    Boolean(String(facts.nextPath || "").trim()) &&
    (!nextPath ||
      (facts.isGlobalSuperAdmin
        ? !isAuthorizedNextForGsa(nextPath)
        : !isAuthorizedNextForModules(nextPath, facts.authorizedModules)));

  if (facts.isGlobalSuperAdmin) {
    if (nextPath && isAuthorizedNextForGsa(nextPath)) {
      return { kind: "redirect", path: nextPath, reason: "gsa-deep-link" };
    }
    return {
      kind: "redirect",
      path: hadUnauthorizedNext
        ? withResumeUnavailableNotice("/super-admin/dashboard")
        : "/super-admin/dashboard",
      reason: hadUnauthorizedNext ? "unauthorized-deep-link-fallback" : "gsa-dashboard",
    };
  }

  if (facts.entryModule === "GLOBAL") {
    return {
      kind: "deny",
      message: "Invalid credentials or you do not have access to this module.",
      reason: "gsa-login-without-gsa",
    };
  }

  if (nextPath && isAuthorizedNextForModules(nextPath, facts.authorizedModules)) {
    return { kind: "redirect", path: nextPath, reason: "authorized-deep-link" };
  }

  if (facts.entryModule && facts.entryModule !== "SMART") {
    const entry = facts.entryModule;
    const match = facts.destinations.find((row) => row.module === entry);
    if (!match) {
      return {
        kind: "deny",
        message: "Invalid credentials or you do not have access to this module.",
        reason: "module-login-unauthorized",
      };
    }
    return {
      kind: "redirect",
      path: hadUnauthorizedNext ? withResumeUnavailableNotice(match.path) : match.path,
      reason: hadUnauthorizedNext
        ? "unauthorized-deep-link-fallback"
        : "module-login-preference",
    };
  }

  if (isDualStudentModuleChoice(facts, hadUnauthorizedNext)) {
    return {
      kind: "redirect",
      path: MODULE_SELECT_PATH,
      reason: "student-module-choice",
    };
  }

  if (facts.destinations.length >= 1) {
    const chosen = preferredDestination(facts.destinations);
    return {
      kind: "redirect",
      path: hadUnauthorizedNext ? withResumeUnavailableNotice(chosen.path) : chosen.path,
      reason: hadUnauthorizedNext
        ? "unauthorized-deep-link-fallback"
        : facts.destinations.length === 1
          ? "single-module"
          : "preferred-module",
    };
  }

  return {
    kind: "redirect",
    path: hadUnauthorizedNext
      ? withResumeUnavailableNotice("/access-pending")
      : "/access-pending",
    reason: hadUnauthorizedNext ? "unauthorized-deep-link-fallback" : "no-assignments",
  };
}

/** Academics, then Admissions, then Placements. Never the retired module-card page. */
function isDualStudentModuleChoice(
  facts: PostLoginLandingFacts,
  hadUnauthorizedNext: boolean,
): boolean {
  if (hadUnauthorizedNext) return false;
  if (facts.isGlobalSuperAdmin) return false;
  if (facts.entryModule && facts.entryModule !== "SMART") return false;
  if (facts.destinations.length !== 2) return false;
  const hasAcademicsStudent = facts.destinations.some(
    (row) => row.module === "ACADEMICS" && row.role === "STUDENT",
  );
  const hasPlacementsStudent = facts.destinations.some(
    (row) => row.module === "PLACEMENTS" && row.role === "STUDENT",
  );
  return hasAcademicsStudent && hasPlacementsStudent;
}

function preferredDestination(destinations: LandingDestination[]): LandingDestination {
  return [...destinations].sort(
    (left, right) => OS_MODULES.indexOf(left.module) - OS_MODULES.indexOf(right.module),
  )[0]!;
}

function assertNotLegacyGateway(decision: PostLoginLandingDecision): PostLoginLandingDecision {
  if (decision.kind === "redirect" && (decision.path === "/" || decision.path.startsWith("/?"))) {
    return {
      kind: "redirect",
      path: "/unauthorized",
      reason: "blocked-legacy-gateway",
    };
  }
  return decision;
}

export function pickBestLoginRole(
  module: OsModule,
  heldRoles: ReadonlySet<string>,
): LoginRoleCode | null {
  for (const option of loginRolesForModule(module)) {
    if (heldRoles.has(option.code)) {
      return option.code;
    }
  }
  return null;
}

export function destinationForModuleRole(
  module: OsModule,
  role: LoginRoleCode,
): LandingDestination {
  return {
    module,
    role,
    path: workspaceForModuleRole(module, role),
  };
}

function isAuthorizedNextForGsa(nextPath: string): boolean {
  const pathname = nextPath.split("?")[0] ?? nextPath;
  if (isGlobalSuperAdminPath(pathname)) return true;
  if (isVendorAppPath(pathname)) return true;
  return moduleFromPathname(pathname) != null;
}

function isAuthorizedNextForModules(
  nextPath: string,
  authorizedModules: OsModule[],
): boolean {
  const pathname = nextPath.split("?")[0] ?? nextPath;
  if (isGlobalSuperAdminPath(pathname)) return false;
  if (isVendorAppPath(pathname)) return false;
  const moduleCode = moduleFromPathname(pathname);
  return Boolean(moduleCode && authorizedModules.includes(moduleCode));
}
