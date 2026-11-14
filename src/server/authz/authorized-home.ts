import "server-only";

import { isAppError } from "@/lib/errors/app-error";
import { SMART_LOGIN } from "@/lib/modules/paths";
import { resolvePostLoginLanding } from "@/server/authz/post-login-landing";
import { requireAuthenticatedUser } from "@/server/authz/require-user";

/**
 * Dashboard for the signed-in user, or the unified login when nobody is signed in.
 * Never returns the retired three-module home.
 */
export async function authorizedDashboardHref(): Promise<string | null> {
  try {
    const session = await requireAuthenticatedUser();
    if (session.user.status !== "ACTIVE") return SMART_LOGIN;
    const decision = await resolvePostLoginLanding({
      session,
      entryModule: "SMART",
      nextRaw: "",
    });
    if (decision.kind === "redirect" && decision.path && decision.path !== "/") {
      return decision.path;
    }
    return "/access-pending";
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") return SMART_LOGIN;
    return null;
  }
}
