import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";
import { AppError } from "@/lib/errors/app-error";

/**
 * Request-scoped authenticated Supabase client.
 * React `cache()` dedupes within a single RSC/server-action request only —
 * never across users or HTTP requests.
 */
export const createAuthenticatedServerClient = cache(async () => {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Sign-in is temporarily unavailable. Please try again shortly.");
  }

  assertPublicSupabaseDeploymentIsolationFromEnv();

  const env = getPublicEnv();
  const cookieStore = await cookies();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot always set cookies. Middleware refresh covers this.
        }
      },
    },
  });
});
