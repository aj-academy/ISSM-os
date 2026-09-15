"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";

export function createBrowserSupabaseClient() {
  if (!isPublicSupabaseConfigured()) {
    throw new Error("Authentication is not configured.");
  }

  const env = getPublicEnv();
  return createBrowserClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
