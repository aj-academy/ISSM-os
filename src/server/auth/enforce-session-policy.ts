import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  evaluateSessionPolicy,
  isSessionPolicyEnabled,
} from "@/lib/auth/session-policy";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  clearSessionPolicyCookies,
  ensureSessionPolicyTimestamps,
} from "@/server/auth/session-policy-cookies";

/**
 * Server-side absolute and idle expiry. Runs only when the rollout flag is on.
 * Signs out this device only; other devices keep their own cookies and sessions.
 */
export async function enforceSessionPolicy(isGlobalSuperAdmin: boolean) {
  if (!isSessionPolicyEnabled()) return;

  const now = Date.now();
  const stamps = await ensureSessionPolicyTimestamps(now);
  const decision = evaluateSessionPolicy({
    startedAt: stamps.startedAt!,
    lastActivityAt: stamps.lastActivityAt ?? stamps.startedAt!,
    isGlobalSuperAdmin,
    now,
  });

  if (decision.kind !== "expired") return;

  try {
    const supabase = await createAuthenticatedServerClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Cookie clear below still forces reauthentication on the next request.
  }
  await clearSessionPolicyCookies();
  throw new AppError(
    "UNAUTHENTICATED",
    decision.reason === "absolute"
      ? "Your session has reached its maximum lifetime. Sign in again."
      : "Your session expired after inactivity. Sign in again.",
  );
}
