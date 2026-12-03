import "server-only";

import { classifyLoginIdentifier } from "@/lib/auth/login-identifier";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Resolve a login identifier to the Auth email used by Supabase.
 * - Email identifiers pass through (normalized).
 * - Usernames require a privileged server lookup; never expose results to the browser.
 * Returns null for unknown/ambiguous/inactive — callers must use a generic auth failure.
 */
export async function resolveLoginEmail(rawIdentifier: string): Promise<string | null> {
  const classified = classifyLoginIdentifier(rawIdentifier);
  if (!classified.ok) return null;

  if (classified.kind === "email") {
    return classified.value;
  }

  if (!isServiceRoleConfigured()) {
    logger.warn("Username login unavailable: privileged DB client not configured");
    throw new AppError("INTERNAL_ERROR");
  }

  // Privileged server lookup only. Never return the resolved email to the browser;
  // callers use it solely for signInWithPassword and then emit a generic failure.
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("users")
    .select("email")
    .eq("login_username", classified.value)
    .eq("status", "ACTIVE")
    .limit(2);

  if (error) {
    logger.warn("Username login lookup failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
  }

  const rows = data ?? [];
  if (rows.length !== 1) return null;
  const email = String(rows[0]?.email ?? "")
    .trim()
    .toLowerCase();
  return email.includes("@") ? email : null;
}
