"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { redirect } from "next/navigation";
import { isPublicSupabaseConfigured, getPublicEnv } from "@/lib/env/public";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { assertActiveStatus } from "@/server/authz/policies";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { parseOsModule } from "@/lib/modules/catalog";
import {
  MODULE_DASHBOARD,
  moduleDeniedPath,
  pathIsInsideModule,
  pickAcademicLandingPath,
  safeAppPath,
} from "@/lib/modules/paths";
import { listAuthorizedModules } from "@/server/authz/modules";

export type ActionResult =
  | { ok: true; message?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function safeAuthFailure(): ActionResult {
  return { ok: false, message: "Invalid email or password." };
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

    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: session.roles[0] ?? null,
      action: "AUTH_LOGIN",
      entityType: "users",
      entityId: session.user.id,
    });

    const requestedModule = parseOsModule(formData.get("module")) ?? "ACADEMICS";
    const modules = await listAuthorizedModules(session.user.id);
    if (!modules.includes(requestedModule)) {
      redirect(moduleDeniedPath(requestedModule));
    }

    const nextPath = safeAppPath(String(formData.get("next") || ""), "");
    if (nextPath && pathIsInsideModule(nextPath, requestedModule)) {
      redirect(nextPath);
    }
    if (requestedModule === "ACADEMICS") {
      redirect(pickAcademicLandingPath(session.roles));
    }
    redirect(MODULE_DASHBOARD[requestedModule]);
  } catch (error) {
    if (isRedirectError(error)) {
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
    throw error;
  }
}

export async function logoutAction() {
  if (!isPublicSupabaseConfigured()) {
    redirect("/");
  }

  const supabase = await createAuthenticatedServerClient();
  try {
    const session = await requireAuthenticatedUser();
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: session.roles[0] ?? null,
      action: "AUTH_LOGOUT",
      entityType: "users",
      entityId: session.user.id,
    });
  } catch {
    // Best-effort audit. Always clear the session.
  }

  await supabase.auth.signOut();
  redirect("/");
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
  const env = getPublicEnv();
  const requestedModule = parseOsModule(formData.get("module")) ?? "ACADEMICS";
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env.NEXT_PUBLIC_APP_URL}/reset-password?module=${requestedModule}`,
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
