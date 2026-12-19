import "server-only";

import { classifySessionProbeError } from "@/lib/auth/session-validation";
import { logger } from "@/lib/logger/logger";
import { resolveLoginEmail } from "@/server/auth/resolve-login-email";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export const AUTH_SERVICE_UNAVAILABLE = "Sign-in is temporarily unavailable. Please try again shortly.";

export async function signInWithResolvedPassword(identifier: string, password: string) {
  try {
    const email = await resolveLoginEmail(identifier);
    if (!email) return { kind: "invalid" } as const;

    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const status = classifySessionProbeError(error);
      logger.warn("Password sign-in rejected", { status: error.status, code: error.code, category: status });
      if (status === "network" || status === "timeout" || status === "transient") {
        return { kind: "unavailable" } as const;
      }
      return { kind: "invalid" } as const;
    }
    if (!data.session) {
      logger.warn("Password sign-in returned without a session");
      return { kind: "unavailable" } as const;
    }

    logger.info("Password sign-in issued a session");
    return { kind: "authenticated", supabase } as const;
  } catch (error) {
    logger.warn("Password sign-in could not complete", { category: classifySessionProbeError(error) });
    return { kind: "unavailable" } as const;
  }
}
