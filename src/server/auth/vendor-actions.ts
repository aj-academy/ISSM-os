"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { redirect } from "next/navigation";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { forgotPasswordSchema, loginSchema } from "@/lib/validation/auth";
import { resolveAppUrl } from "@/lib/env/app-url";
import { recordAuthAuditEvent } from "@/server/audit/write-audit";
import { AUTH_SERVICE_UNAVAILABLE, signInWithResolvedPassword } from "@/server/auth/password-sign-in";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { loadVendorPortalAccessState } from "@/server/authz/vendor-portal";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  clearSessionPolicyCookies,
  resolveAuthSessionIdentity,
  stampSessionPolicyStart,
} from "@/server/auth/session-policy-cookies";
import {
  clearRecoveryCookies,
  clearRecoveryResetDoneCookie,
} from "@/server/auth/recovery-state-cookies";
import { isVendorAppPath, safeReturnPath } from "@/lib/modules/paths";
import type { ActionResult } from "@/server/auth/actions";

function safeAuthFailure(): ActionResult {
  return { ok: false, message: "Invalid email or password." };
}

function isLoginNavigationRedirect(error: unknown): boolean {
  if (isRedirectError(error)) return true;
  if (error && typeof error === "object" && "digest" in error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    if (digest.includes("NEXT_REDIRECT")) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /NEXT_REDIRECT|destination stream closed early/i.test(message);
}

export async function vendorLoginAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Authentication is not configured." };
  }

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { ok: false, message: "Enter a valid email or username and password." };
  }

  const result = await signInWithResolvedPassword(parsed.data.email, parsed.data.password);
  if (result.kind === "invalid") return safeAuthFailure();
  if (result.kind === "unavailable") return { ok: false, message: AUTH_SERVICE_UNAVAILABLE };
  const { supabase } = result;
  let sessionPrepared = false;

  try {
    // Stamp before authz so a leftover absolute cookie cannot fail a fresh login.
    const identity = await resolveAuthSessionIdentity(supabase);
    if (!identity) {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return {
        ok: false,
        message: `Your workspace could not be loaded. This was not an invalid password. Reference ${crypto.randomUUID()}.`,
      };
    }
    await stampSessionPolicyStart(identity);
    await clearRecoveryCookies();
    await clearRecoveryResetDoneCookie();
    sessionPrepared = true;
    const session = await requireAuthenticatedUser();
    if (session.user.status !== "ACTIVE") {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return { ok: false, message: "Your account is not active." };
    }

    const access = await loadVendorPortalAccessState(
      session.user.id,
      session.user.institution_id,
    );

    if (access.kind === "NONE") {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return {
        ok: false,
        message: "You do not have access to the vendor portal.",
      };
    }
    if (access.kind === "SUSPENDED") {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return {
        ok: false,
        message: "This vendor account is suspended. Contact Admissions for help.",
      };
    }
    if (access.kind === "INACTIVE") {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return {
        ok: false,
        message: "This vendor account is deactivated. Contact Admissions for help.",
      };
    }

    await recordAuthAuditEvent(supabase, "AUTH_LOGIN");
    const requestedNext = String(formData.get("next") || "").trim();
    const next = safeReturnPath(requestedNext);
    if (next && isVendorAppPath(next.split("?")[0] ?? next)) {
      redirect(next);
    }
    const fallback =
      requestedNext.length > 0
        ? "/vendor/dashboard?notice=resume-unavailable"
        : "/vendor/dashboard";
    redirect(fallback);
  } catch (error) {
    if (isLoginNavigationRedirect(error)) {
      throw error;
    }
    if (!sessionPrepared || (error instanceof AppError && (error.code === "FORBIDDEN" || error.code === "UNAUTHENTICATED"))) {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
    } else {
      await recordAuthAuditEvent(supabase, "AUTH_LOGIN");
    }
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return { ok: false, message: error.safeMessage };
    }
    const reference = crypto.randomUUID();
    logger.error("Vendor login post-auth failed", { reference });
    return {
      ok: false,
      message: `Your workspace could not be loaded. This was not an invalid password. Reference ${reference}.`,
    };
  }
}

export async function vendorForgotPasswordAction(formData: FormData): Promise<ActionResult> {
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
    logger.warn("Vendor forgot password blocked: app URL unavailable for this environment");
    return {
      ok: false,
      message:
        "Password reset is temporarily unavailable for this environment. Contact your administrator.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const redirectTo = `${redirectOrigin}/auth/callback?next=${encodeURIComponent("/reset-password?module=VENDOR")}`;
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo });
  if (error) {
    const code = String(error.code ?? "").toLowerCase();
    const msg = String(error.message ?? "").toLowerCase();
    const status = error.status ?? null;
    const isRateLimit = status === 429 || code === "over_email_send_rate_limit" || /rate.?limit/.test(`${code} ${msg}`);
    const isSmtpOrProviderOutage =
      !isRateLimit &&
      ((status !== null && status >= 500) ||
        /smtp|error sending|unable to send|unexpected_failure|timeout|fetch failed/.test(`${code} ${msg}`));

    logger.warn("Vendor forgot password failed", {
      reason: isRateLimit
        ? "VENDOR_RECOVERY_RATE_LIMITED"
        : isSmtpOrProviderOutage
          ? "VENDOR_RECOVERY_EMAIL_DELIVERY_FAILED"
          : "VENDOR_RECOVERY_REQUEST_FAILED",
      status,
    });

    if (isSmtpOrProviderOutage) {
      return {
        ok: false,
        message:
          "Password reset emails are temporarily unavailable. Please try again shortly.",
      };
    }
  }
  // Always generic — do not reveal whether the email exists.
  return {
    ok: true,
    message: "If an account exists for this email address, a password reset link will be sent.",
  };
}

export async function vendorLogoutAction(): Promise<void> {
  const supabase = await createAuthenticatedServerClient();
  try {
    await recordAuthAuditEvent(supabase, "AUTH_LOGOUT");
  } catch {
    // ignore
  }
  await supabase.auth.signOut({ scope: "local" });
  await clearSessionPolicyCookies();
  redirect("/vendor/login");
}

export async function toVendorActionError(error: unknown): Promise<ActionResult> {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
}
