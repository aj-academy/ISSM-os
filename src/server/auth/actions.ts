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
import { isLoginRoleForModule, workspaceForModuleRole } from "@/lib/auth/login-roles";
import { recordAuthAuditEvent } from "@/server/audit/write-audit";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { userHasRequestedModuleRole } from "@/server/authz/login-role";
import { assertActiveStatus } from "@/server/authz/policies";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { parseOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  pathIsInsideModule,
  safeAppPath,
} from "@/lib/modules/paths";
import { listAuthorizedModules } from "@/server/authz/modules";
import { isGlobalSuperAdminRole } from "@/types/roles";

export type ActionResult =
  | { ok: true; message?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function safeAuthFailure(): ActionResult {
  return { ok: false, message: "Invalid email or password." };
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

function parseLoginModule(value: FormDataEntryValue | null): OsModule | "GLOBAL" | null {
  if (value == null || value === "") return null;
  const raw = String(value).trim().toUpperCase();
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
    requestedRole: formData.get("requestedRole") || undefined,
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: "Enter a valid email and password.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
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

    const requestedModule = parseLoginModule(formData.get("module"));
    const isGsa = isGlobalSuperAdminRole(session.roles);

    if (requestedModule === "GLOBAL") {
      if (!isGsa) {
        await supabase.auth.signOut();
        return safeModuleAccessFailure();
      }
      await recordAuthAuditEvent(supabase, "AUTH_LOGIN");
      const nextPath = safeAppPath(String(formData.get("next") || ""), "");
      if (nextPath && nextPath.startsWith("/super-admin")) {
        redirect(nextPath);
      }
      redirect("/super-admin/dashboard");
    }

    const moduleCode = requestedModule ?? "ACADEMICS";
    const requestedRole = (parsed.data.requestedRole || "").trim().toUpperCase();

    if (!requestedRole || !isLoginRoleForModule(moduleCode, requestedRole)) {
      await supabase.auth.signOut();
      return { ok: false, message: "Select a valid role to sign in." };
    }

    const modules = await listAuthorizedModules(session.user.id);
    if (!isGsa && !modules.includes(moduleCode)) {
      await supabase.auth.signOut();
      return safeModuleAccessFailure();
    }

    const hasRole = await userHasRequestedModuleRole(session, moduleCode, requestedRole);
    if (!hasRole) {
      await supabase.auth.signOut();
      return safeModuleAccessFailure();
    }

    await recordAuthAuditEvent(supabase, "AUTH_LOGIN");

    const nextPath = safeAppPath(String(formData.get("next") || ""), "");
    if (nextPath && pathIsInsideModule(nextPath, moduleCode)) {
      redirect(nextPath);
    }

    redirect(workspaceForModuleRole(moduleCode, requestedRole));
  } catch (error) {
    if (isLoginNavigationRedirect(error)) {
      throw error;
    }
    await supabase.auth.signOut();
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return { ok: false, message: error.safeMessage };
    }
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") {
      return {
        ok: false,
        message: "This account is not provisioned. Contact the administrator.",
      };
    }
    logger.error("Login post-auth setup failed", {
      code: error instanceof AppError ? error.code : "UNKNOWN",
    });
    return safeAuthFailure();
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

  await supabase.auth.signOut();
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

  const supabase = await createAuthenticatedServerClient();
  const moduleRaw = String(formData.get("module") || "ACADEMICS").toUpperCase();
  const requestedModule =
    moduleRaw === "GLOBAL" ? "ACADEMICS" : (parseOsModule(moduleRaw) ?? "ACADEMICS");
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${resolveAppUrl()}/auth/callback?next=${encodeURIComponent(`/reset-password?module=${requestedModule}`)}`,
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
