"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { redirect } from "next/navigation";
import { resolveAppUrl } from "@/lib/env/app-url";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";
import { recordAuthAuditEvent } from "@/server/audit/write-audit";
import { resolveLoginEmail } from "@/server/auth/resolve-login-email";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { resolvePostLoginLanding } from "@/server/authz/post-login-landing";
import { assertActiveStatus } from "@/server/authz/policies";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { parseOsModule, type OsModule } from "@/lib/modules/catalog";

export type ActionResult =
  | { ok: true; message?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function safeAuthFailure(): ActionResult {
  return { ok: false, message: "Invalid email or password." };
}

function workspaceLoadFailure(): ActionResult {
  const reference = crypto.randomUUID();
  logger.error("Login post-auth setup failed", { reference });
  return {
    ok: false,
    message: `Your workspace could not be loaded. This was not an invalid password. Reference ${reference}.`,
  };
}

function safeModuleAccessFailure(): ActionResult {
  return {
    ok: false,
    message: "Invalid credentials or you do not have access to this module.",
  };
}

/**
 * Treat successful Next.js redirects as control-flow, never as login failures.
 * Some runtimes surface redirect as digest NEXT_REDIRECT or a closed destination stream.
 */
function isLoginNavigationRedirect(error: unknown): boolean {
  if (isRedirectError(error)) return true;
  if (error && typeof error === "object" && "digest" in error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    if (digest.includes("NEXT_REDIRECT")) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /NEXT_REDIRECT|destination stream closed early/i.test(message);
}

function parseLoginModule(
  value: FormDataEntryValue | null,
): OsModule | "GLOBAL" | "SMART" | null {
  if (value == null || value === "") return "SMART";
  const raw = String(value).trim().toUpperCase();
  if (raw === "SMART" || raw === "AUTO") return "SMART";
  if (raw === "GLOBAL" || raw === "NULL") return "GLOBAL";
  return parseOsModule(raw);
}

export async function loginAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Authentication is not configured." };
  }

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: "Enter a valid email or username and password.",
    };
  }

  const entryModule = parseLoginModule(formData.get("module")) ?? "SMART";
  // Enforce Global Super Admin email-only even if the client posts a username.
  if (entryModule === "GLOBAL" && !parsed.data.email.includes("@")) {
    return safeAuthFailure();
  }

  // Username → email happens only on the server. Failures share the generic message
  // so callers cannot distinguish unknown usernames from bad passwords.
  const email = await resolveLoginEmail(parsed.data.email);
  if (!email) {
    return safeAuthFailure();
  }

  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error) {
    logger.warn("Login failed", {
      reason: error.name,
      status: error.status ?? null,
      code: error.code ?? null,
    });
    return safeAuthFailure();
  }

  try {
    const session = await requireAuthenticatedUser();
    assertActiveStatus(session.user.status);

    // Browser-submitted requestedRole is intentionally ignored — landing is
    // derived only from verified server-side grants.
    const decision = await resolvePostLoginLanding({
      session,
      nextRaw: String(formData.get("next") || ""),
      entryModule,
    });

    if (decision.kind === "deny") {
      await supabase.auth.signOut({ scope: "local" });
      return safeModuleAccessFailure();
    }

    await recordAuthAuditEvent(supabase, "AUTH_LOGIN");
    redirect(decision.path);
  } catch (error) {
    if (isLoginNavigationRedirect(error)) {
      throw error;
    }
    await supabase.auth.signOut({ scope: "local" });
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return { ok: false, message: error.safeMessage };
    }
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") {
      return {
        ok: false,
        message: "This account is not provisioned. Contact the administrator.",
      };
    }
    return workspaceLoadFailure();
  }
}

export async function logoutAction() {
  if (!isPublicSupabaseConfigured()) return;

  const supabase = await createAuthenticatedServerClient();
  try {
    await requireAuthenticatedUser();
    await recordAuthAuditEvent(supabase, "AUTH_LOGOUT");
  } catch {
    // Session may already be gone. Always clear the cookie.
  }

  await supabase.auth.signOut({ scope: "local" });
}

/** Deliberate security action. Ordinary Sign out must not call this. */
export async function signOutAllDevicesAction() {
  if (!isPublicSupabaseConfigured()) return;

  const supabase = await createAuthenticatedServerClient();
  try {
    await requireAuthenticatedUser();
    await recordAuthAuditEvent(supabase, "AUTH_LOGOUT");
  } catch {
    // Session may already be gone. Still revoke refresh tokens when possible.
  }

  await supabase.auth.signOut({ scope: "global" });
}

/** Idle-guard Continue Session: confirm this request still has a valid user. */
export async function continueSessionAction(): Promise<{ ok: boolean }> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false };
  }
  try {
    await requireAuthenticatedUser();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function forgotPasswordAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Authentication is not configured." };
  }

  const parsed = forgotPasswordSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    return { ok: false, message: "Enter a valid email address." };
  }

  let redirectOrigin: string;
  try {
    redirectOrigin = resolveAppUrl();
  } catch {
    logger.warn("Password reset blocked: app URL unavailable for this environment");
    return {
      ok: false,
      message:
        "Password reset is temporarily unavailable for this environment. Contact your administrator.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const moduleRaw = String(formData.get("module") || "ACADEMICS").toUpperCase();
  const requestedModule =
    moduleRaw === "GLOBAL" ? "ACADEMICS" : (parseOsModule(moduleRaw) ?? "ACADEMICS");
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${redirectOrigin}/auth/callback?next=${encodeURIComponent(`/reset-password?module=${requestedModule}`)}`,
  });

  if (error) {
    logger.warn("Password reset request failed", { reason: error.name });
  }

  return {
    ok: true,
    message:
      "If an account exists for that email, a password reset link will be sent.",
  };
}

export async function resetPasswordAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Authentication is not configured." };
  }

  const parsed = resetPasswordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return {
      ok: false,
      message: "Please check the password fields.",
      fieldErrors,
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      ok: false,
      message:
        "This reset link is invalid or has expired. Request a new password reset and try again.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    logger.warn("Password reset failed", { reason: error.name });
    const safe = toSafeClientError(new AppError("INTERNAL_ERROR"));
    return { ok: false, message: safe.message };
  }

  return { ok: true, message: "Password updated. You can sign in." };
}
