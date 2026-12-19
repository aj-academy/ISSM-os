import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getServerEnv, isServiceRoleConfigured } from "@/lib/env/server";
import { assertSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation.server";
import { AppError } from "@/lib/errors/app-error";

export { isServiceRoleConfigured };

/**
 * Privileged database client. RLS is bypassed by SUPABASE_SECRET_KEY.
 *
 * Callers MUST:
 * 1. run only on the server
 * 2. authorize the actor first
 * 3. use this only for provisioning, jobs, imports, audit writes, email worker, or webhooks
 */
export function createServiceRoleClient(options?: { requestTimeoutMs?: number }) {
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Privileged database access is not configured.");
  }

  assertSupabaseDeploymentIsolationFromEnv({ checkSecretKey: true });

  const env = getServerEnv();
  const secret = env.SUPABASE_SECRET_KEY;
  const timeoutMs =
    typeof options?.requestTimeoutMs === "number" &&
    Number.isFinite(options.requestTimeoutMs) &&
    options.requestTimeoutMs > 0
      ? options.requestTimeoutMs
      : null;

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("apikey", secret);
        if (!headers.get("Authorization")) {
          headers.set("Authorization", `Bearer ${secret}`);
        }
        if (!timeoutMs) {
          return fetch(input, { ...init, headers });
        }

        const controller = new AbortController();
        const timer = setTimeout(() => {
          controller.abort(new Error("AUTH_REQUEST_TIMEOUT"));
        }, timeoutMs);
        const signal =
          init?.signal && typeof AbortSignal.any === "function"
            ? AbortSignal.any([init.signal, controller.signal])
            : controller.signal;
        try {
          return await fetch(input, { ...init, headers, signal });
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}
