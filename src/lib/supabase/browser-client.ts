"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";
import { classifySessionProbeError } from "@/lib/auth/session-validation";

let browserClient: SupabaseClient | null = null;
let refreshInFlight: Promise<"authenticated" | "unauthenticated" | "transient"> | null = null;

export function createBrowserSupabaseClient() {
  if (!isPublicSupabaseConfigured()) {
    throw new Error("Sign-in is temporarily unavailable. Please try again shortly.");
  }

  assertPublicSupabaseDeploymentIsolationFromEnv();

  if (browserClient) return browserClient;

  const env = getPublicEnv();
  browserClient = createBrowserClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { isSingleton: true },
  );
  return browserClient;
}

/**
 * One in-flight browser refresh shared across callers (identity guard, focus recovery).
 * Concurrent tabs still have independent refresh tokens after separate logins;
 * within one document we never stack refreshSession() calls.
 */
export async function refreshBrowserSessionOnce(): Promise<
  "authenticated" | "unauthenticated" | "transient"
> {
  if (!isPublicSupabaseConfigured()) return "transient";
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error } = await supabase.auth.refreshSession();
      if (error) {
        const status = classifySessionProbeError(error);
        if (status === "revoked" || status === "unauthenticated" || status === "expired") {
          return "unauthenticated";
        }
        return "transient";
      }
      if (data.session?.user?.id) return "authenticated";
      return "transient";
    } catch (error) {
      const status = classifySessionProbeError(error);
      if (status === "revoked" || status === "unauthenticated" || status === "expired") {
        return "unauthenticated";
      }
      return "transient";
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}
