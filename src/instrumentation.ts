import "server-only";

/**
 * Server startup isolation check for deployed environments.
 * Does not change Production behaviour when URL already targets Production.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { assertSupabaseDeploymentIsolationFromEnv } = await import(
    "@/lib/env/supabase-deployment-isolation.server"
  );

  assertSupabaseDeploymentIsolationFromEnv({
    checkSecretKey: process.env.SUPABASE_SECRET_KEY ? true : false,
  });
}
