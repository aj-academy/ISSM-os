import "server-only";

import {
  assertSupabaseDeploymentIsolation,
  assertPublicSupabaseDeploymentIsolationFromEnv,
} from "@/lib/env/supabase-deployment-isolation";

/**
 * Server-only isolation assert. May optionally pair SUPABASE_SECRET_KEY JWT `ref`
 * with NEXT_PUBLIC_SUPABASE_URL. Never log or return secret values.
 */
export function assertSupabaseDeploymentIsolationFromEnv(options?: {
  checkSecretKey?: boolean;
}): void {
  if (!options?.checkSecretKey) {
    assertPublicSupabaseDeploymentIsolationFromEnv();
    return;
  }

  const expectedProjectRef =
    process.env.ISSM_EXPECTED_SUPABASE_REF ||
    process.env.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ||
    process.env.ISSM_EXPECTED_SUPABASE_REF_BUILD ||
    "";

  const vercelEnv =
    process.env.VERCEL_ENV ||
    process.env.ISSM_DEPLOYMENT_SURFACE ||
    process.env.NEXT_PUBLIC_VERCEL_ENV ||
    "";

  assertSupabaseDeploymentIsolation({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: process.env.SUPABASE_SECRET_KEY,
    expectedProjectRef,
    vercelEnv,
    vercel: process.env.VERCEL,
    checkSecretKey: true,
  });
}
