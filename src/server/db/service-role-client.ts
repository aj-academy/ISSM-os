import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getServerEnv, isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";

/**
 * Privileged database client. RLS is bypassed by SUPABASE_SECRET_KEY.
 *
 * Callers MUST:
 * 1. run only on the server
 * 2. authorize the actor first
 * 3. use this only for provisioning, jobs, imports, audit writes, email worker, or webhooks
 */
export function createServiceRoleClient() {
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Privileged database access is not configured.");
  }

  const env = getServerEnv();
  const secret = env.SUPABASE_SECRET_KEY;

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("apikey", secret);
        const target = String(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        if (!target.includes("/auth/v1/") && headers.get("Authorization") === `Bearer ${secret}`) {
          headers.delete("Authorization");
        }
        return fetch(input, { ...init, headers });
      },
    },
  });
}
