import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  evaluateSessionPolicy,
  isSessionPolicyEnabled,
} from "@/lib/auth/session-policy";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  clearSessionPolicyCookies,
  readTrustedSessionPolicyStamps,
  type AuthSessionIdentity,
} from "@/server/auth/session-policy-cookies";

async function invalidateLocalSession(message: string): Promise<never> {
  try {
    const supabase = await createAuthenticatedServerClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Cookie clear below still forces reauthentication on the next request.
  }
  await clearSessionPolicyCookies();
  throw new AppError("UNAUTHENTICATED", message);
}

/**
 * Server-side absolute and idle expiry. Runs only when the rollout flag is on.
 * Signs out this device only; other devices keep their own cookies and sessions.
 *
 * Missing or tampered start stamps never mint a new absolute lifetime.
 */
export async function enforceSessionPolicy(input: {
  isGlobalSuperAdmin: boolean;
  identity: AuthSessionIdentity;
}) {
  if (!isSessionPolicyEnabled()) return;

  const now = Date.now();
  const stamps = await readTrustedSessionPolicyStamps(input.identity, now);
  if (stamps.kind !== "ok") {
    return invalidateLocalSession(
      "Your session policy could not be verified. Sign in again to continue.",
    );
  }

  const decision = evaluateSessionPolicy({
    startedAt: stamps.startedAt,
    lastActivityAt: stamps.lastActivityAt,
    isGlobalSuperAdmin: input.isGlobalSuperAdmin,
    now,
  });

  if (decision.kind !== "expired") return;

  return invalidateLocalSession(
    decision.reason === "absolute"
      ? "Your session has reached its maximum lifetime. Sign in again."
      : "Your session expired after inactivity. Sign in again.",
  );
}
