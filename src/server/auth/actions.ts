"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { resolveAppUrl } from "@/lib/env/app-url";
import {
  getPublicSupabaseConfigDiagnostics,
  isPublicSupabaseConfigured,
} from "@/lib/env/public";
import { AppError, isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";
import { recordAuthAuditEvent } from "@/server/audit/write-audit";
import { AUTH_SERVICE_UNAVAILABLE, signInWithResolvedPassword } from "@/server/auth/password-sign-in";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { resolvePostLoginLanding } from "@/server/authz/post-login-landing";
import { assertActiveStatus } from "@/server/authz/policies";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  clearSessionPolicyCookies,
  readTrustedSessionPolicyStamps,
  resolveAuthSessionIdentity,
  stampSessionPolicyStart,
  touchSessionPolicyActivity,
} from "@/server/auth/session-policy-cookies";
import {
  claimRecoveryNonceLocally,
  clearRecoveryCookies,
  clearRecoveryResetDoneCookie,
  markRecoveryResetDoneCookie,
  releaseRecoveryNonceClaim,
  verifyActiveRecoverySession,
} from "@/server/auth/recovery-state-cookies";
import {
  evaluateSessionPolicy,
  isSessionPolicyEnabled,
} from "@/lib/auth/session-policy";
import {
  classifySessionProbeError,
  requiresSessionReauth,
  snapshotKindForStatus,
  type SessionPolicyFailureClass,
  type SessionPolicySnapshotKind,
  type SessionValidationStatus,
} from "@/lib/auth/session-validation";
import { isGlobalSuperAdminRole } from "@/types/roles";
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

/**
 * Schedule AUTH_LOGIN audit persistence after the redirect response starts using
 * Next.js `after()` (serverless `waitUntil`) so the audit RPC reliably settles
 * without adding latency to login or ever failing authentication.
 */
function scheduleLoginAudit(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
): void {
  const run = async () => {
    try {
      await recordAuthAuditEvent(supabase, "AUTH_LOGIN");
    } catch {
      // recordAuthAuditEvent already logs; never reject post-response audit.
    }
  };
  try {
    after(run);
  } catch {
    // Outside a Next.js request scope (e.g., direct unit tests), fall back cleanly.
    void run();
  }
}

export async function loginAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Sign-in is temporarily unavailable. Please try again shortly." };
  }

  // Preview must authenticate against QA only. A QA URL with Production keys
  // (or the reverse) yields generic Auth failures that look like bad passwords.
  if (process.env.VERCEL_ENV === "preview") {
    const diag = getPublicSupabaseConfigDiagnostics();
    if (!diag.urlMatchesQaHost) {
      logger.error("Preview login blocked: Supabase URL is not the QA project", {
        vercelPreviewEnv: diag.vercelPreviewEnv,
        urlHasHttps: diag.urlHasHttps,
      });
      return {
        ok: false,
        message:
          "Preview Auth is not wired to the QA Supabase project. Ask an operator to set Preview-only QA Supabase URL, publishable key, secret key, and ISSM_EXPECTED_SUPABASE_REF for this branch.",
      };
    }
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

  const result = await signInWithResolvedPassword(parsed.data.email, parsed.data.password);
  if (result.kind === "invalid") return safeAuthFailure();
  if (result.kind === "unavailable") return { ok: false, message: AUTH_SERVICE_UNAVAILABLE };
  const { supabase } = result;
  let sessionPrepared = false;

  try {
    // Stamp before requireAuthenticatedUser so leftover absolute cookies from a
    // prior device-local session cannot fail a fresh password login.
    const identity = await resolveAuthSessionIdentity(supabase);
    if (!identity) {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
      return workspaceLoadFailure();
    }
    await Promise.all([
      stampSessionPolicyStart(identity),
      clearRecoveryCookies(),
      clearRecoveryResetDoneCookie(),
    ]);
    sessionPrepared = true;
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
      await clearSessionPolicyCookies();
      return safeModuleAccessFailure();
    }

    // Persist AUTH_LOGIN reliably post-response without blocking redirect latency.
    scheduleLoginAudit(supabase);
    redirect(decision.path);
  } catch (error) {
    if (isLoginNavigationRedirect(error)) {
      throw error;
    }
    if (!sessionPrepared || (isAppError(error) && (error.code === "FORBIDDEN" || error.code === "UNAUTHENTICATED"))) {
      await supabase.auth.signOut({ scope: "local" });
      await clearSessionPolicyCookies();
    } else {
      scheduleLoginAudit(supabase);
    }
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return { ok: false, message: error.safeMessage };
    }
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") {
      return {
        ok: false,
        message: "This account is not set up yet. Contact the administrator.",
      };
    }
    return workspaceLoadFailure();
  }
}

/**
 * Local logout is the default: clears this browser's session cookies only.
 * Global logout revokes refresh tokens on all devices — use for admin-driven
 * revoke / "sign out everywhere", not ordinary Sign out clicks.
 */
export async function logoutAction(options?: { scope?: "local" | "global" }) {
  if (!isPublicSupabaseConfigured()) return;

  const scope = options?.scope === "global" ? "global" : "local";
  const supabase = await createAuthenticatedServerClient();
  try {
    await requireAuthenticatedUser();
    // Audit catalogue only has AUTH_LOGOUT; scope is enforced by signOut options.
    await recordAuthAuditEvent(supabase, "AUTH_LOGOUT");
  } catch {
    // Session may already be gone. Always clear the cookie.
  }

  // Ordinary Sign out uses local scope. Global revoke stays on signOutAllDevicesAction.
  await supabase.auth.signOut({ scope });
  await clearSessionPolicyCookies();
}

/** Deliberate security action. Ordinary Sign out must not call this. */
export async function signOutAllDevicesAction() {
  if (!isPublicSupabaseConfigured()) return;

  const supabase = await createAuthenticatedServerClient();
  try {
    const session = await requireAuthenticatedUser();
    const { revokeAllPushDevicesForUser } = await import(
      "@/server/services/notifications/v1-inbox"
    );
    await revokeAllPushDevicesForUser(session.user.id, session.user.institution_id);
    await recordAuthAuditEvent(supabase, "AUTH_LOGOUT");
  } catch {
    // Session may already be gone. Still revoke refresh tokens when possible.
  }

  await supabase.auth.signOut({ scope: "global" });
  await clearSessionPolicyCookies();
}

export type SessionPolicySnapshot = {
  ok: boolean;
  enabled: boolean;
  kind: SessionPolicySnapshotKind;
  /** Fine-grained validation outcome. Prefer this over treating !ok as logout. */
  status: SessionValidationStatus;
  /** True only for verified expiry, revocation, or missing identity. */
  requiresReauth: boolean;
  warningKind?: "idle" | "absolute";
  remainingMs?: number;
  absoluteExpiresAt?: number;
  idleExpiresAt?: number;
  canContinueIdle?: boolean;
  failureClass?: SessionPolicyFailureClass;
};

function unreachableSnapshot(
  status: Extract<
    SessionValidationStatus,
    "network" | "timeout" | "transient" | "indeterminate"
  >,
): SessionPolicySnapshot {
  return {
    ok: false,
    enabled: true,
    kind: "unreachable",
    status,
    requiresReauth: false,
    canContinueIdle: false,
    failureClass: status,
  };
}

function reauthSnapshot(
  status: Extract<SessionValidationStatus, "expired" | "revoked" | "unauthenticated">,
  extras?: Partial<SessionPolicySnapshot>,
): SessionPolicySnapshot {
  return {
    ok: false,
    enabled: true,
    kind: snapshotKindForStatus(status),
    status,
    requiresReauth: true,
    canContinueIdle: false,
    ...extras,
  };
}

function classifyCaughtSessionError(error: unknown): SessionValidationStatus {
  if (isAppError(error)) {
    if (error.code === "UNAUTHENTICATED") {
      return classifySessionProbeError(error.cause) === "revoked" ? "revoked" : "unauthenticated";
    }
    if (error.code === "INTERNAL_ERROR" || error.code === "RATE_LIMITED") {
      const causeStatus = classifySessionProbeError(error.cause);
      return causeStatus === "timeout" || causeStatus === "network" ? causeStatus : "transient";
    }
    return "indeterminate";
  }
  return classifySessionProbeError(error);
}

/** Idle Continue Session: validates the user and resets idle only. */
export async function continueSessionAction(): Promise<{
  ok: boolean;
  requiresReauth?: boolean;
  status?: SessionValidationStatus;
  absoluteExpiresAt?: number;
  idleExpiresAt?: number;
}> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, requiresReauth: true, status: "unauthenticated" };
  }
  try {
    const session = await requireAuthenticatedUser();
    if (isSessionPolicyEnabled()) {
      const supabase = await createAuthenticatedServerClient();
      const identity = await resolveAuthSessionIdentity(supabase);
      if (!identity) {
        return { ok: false, requiresReauth: true, status: "unauthenticated" };
      }
      const now = Date.now();
      const stamps = await readTrustedSessionPolicyStamps(identity, now);
      if (stamps.kind === "invalid") {
        return { ok: false, requiresReauth: true, status: "revoked" };
      }
      if (stamps.kind !== "ok") {
        return { ok: false, requiresReauth: false, status: "indeterminate" };
      }
      const decision = evaluateSessionPolicy({
        startedAt: stamps.startedAt,
        lastActivityAt: stamps.lastActivityAt,
        isGlobalSuperAdmin: isGlobalSuperAdminRole(session.roles),
        now,
      });
      if (decision.kind === "expired") {
        return {
          ok: false,
          requiresReauth: true,
          status: "expired",
          absoluteExpiresAt: decision.absoluteExpiresAt,
          idleExpiresAt: decision.idleExpiresAt,
        };
      }
      await touchSessionPolicyActivity(identity, now);
      const refreshed = evaluateSessionPolicy({
        startedAt: stamps.startedAt,
        lastActivityAt: now,
        isGlobalSuperAdmin: isGlobalSuperAdminRole(session.roles),
        now,
      });
      return {
        ok: true,
        requiresReauth: false,
        status: "active",
        absoluteExpiresAt: refreshed.absoluteExpiresAt,
        idleExpiresAt: refreshed.idleExpiresAt,
      };
    }
    return { ok: true, requiresReauth: false, status: "active" };
  } catch (error) {
    const status = classifyCaughtSessionError(error);
    return {
      ok: false,
      requiresReauth: requiresSessionReauth(status),
      status,
    };
  }
}

/**
 * Client warning UI reads deadlines from httpOnly stamps + live roles.
 * Temporary network / timeout / unknown failures return kind=unreachable and
 * requiresReauth=false so the client must not call logoutAction.
 */
export async function getSessionPolicySnapshotAction(): Promise<SessionPolicySnapshot> {
  if (!isSessionPolicyEnabled()) {
    return {
      ok: true,
      enabled: false,
      kind: "disabled",
      status: "disabled",
      requiresReauth: false,
    };
  }
  if (!isPublicSupabaseConfigured()) {
    return reauthSnapshot("unauthenticated");
  }

  try {
    const session = await requireAuthenticatedUser();
    const supabase = await createAuthenticatedServerClient();

    const identity = await resolveAuthSessionIdentity(supabase);
    if (!identity) {
      return reauthSnapshot("unauthenticated");
    }

    const now = Date.now();
    const stamps = await readTrustedSessionPolicyStamps(identity, now);
    if (stamps.kind === "invalid") {
      // Identity/cookie mismatch is treated as a definitive session break.
      return reauthSnapshot("revoked");
    }
    if (stamps.kind !== "ok") {
      // Missing stamps are indeterminate — do not invent expiry or mint a new absolute start.
      return unreachableSnapshot("indeterminate");
    }

    const decision = evaluateSessionPolicy({
      startedAt: stamps.startedAt,
      lastActivityAt: stamps.lastActivityAt,
      isGlobalSuperAdmin: isGlobalSuperAdminRole(session.roles),
      now,
    });

    if (decision.kind === "expired") {
      return reauthSnapshot("expired", {
        warningKind: decision.reason,
        absoluteExpiresAt: decision.absoluteExpiresAt,
        idleExpiresAt: decision.idleExpiresAt,
      });
    }

    if (decision.kind === "warning") {
      return {
        ok: true,
        enabled: true,
        kind: "warning",
        status: "warning",
        requiresReauth: false,
        warningKind: decision.warningKind,
        remainingMs: decision.remainingMs,
        absoluteExpiresAt: decision.absoluteExpiresAt,
        idleExpiresAt: decision.idleExpiresAt,
        canContinueIdle: decision.warningKind === "idle",
      };
    }

    return {
      ok: true,
      enabled: true,
      kind: "active",
      status: "active",
      requiresReauth: false,
      absoluteExpiresAt: decision.absoluteExpiresAt,
      idleExpiresAt: decision.idleExpiresAt,
      canContinueIdle: true,
    };
  } catch (error) {
    const status = classifyCaughtSessionError(error);
    if (requiresSessionReauth(status)) {
      return reauthSnapshot(status === "revoked" ? "revoked" : "unauthenticated");
    }
    return unreachableSnapshot(
      status === "timeout" || status === "network" || status === "transient"
        ? status
        : "indeterminate",
    );
  }
}

/** Throttled genuine-activity heartbeat. Does not extend absolute lifetime. */
export async function touchSessionActivityAction(): Promise<{
  ok: boolean;
  requiresReauth?: boolean;
  status?: SessionValidationStatus;
}> {
  if (!isSessionPolicyEnabled() || !isPublicSupabaseConfigured()) {
    return { ok: true, requiresReauth: false, status: "disabled" };
  }
  try {
    await requireAuthenticatedUser();
    const supabase = await createAuthenticatedServerClient();
    const identity = await resolveAuthSessionIdentity(supabase);
    if (!identity) {
      return { ok: false, requiresReauth: true, status: "unauthenticated" };
    }
    await touchSessionPolicyActivity(identity);
    return { ok: true, requiresReauth: false, status: "active" };
  } catch (error) {
    const status = classifyCaughtSessionError(error);
    return {
      ok: false,
      requiresReauth: requiresSessionReauth(status),
      status,
    };
  }
}

export async function forgotPasswordAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Sign-in is temporarily unavailable. Please try again shortly." };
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
  const moduleRaw = String(formData.get("module") || "ACADEMICS").trim().toUpperCase();
  const requestedModule =
    moduleRaw === "GLOBAL"
      ? "GLOBAL"
      : moduleRaw === "SMART"
        ? "SMART"
        : (parseOsModule(moduleRaw) ?? "ACADEMICS");
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${redirectOrigin}/auth/callback?next=${encodeURIComponent(`/reset-password?module=${requestedModule}`)}`,
  });

  if (error) {
    const code = String(error.code ?? "").toLowerCase();
    const msg = String(error.message ?? "").toLowerCase();
    const status = error.status ?? null;
    const isRateLimit = status === 429 || code === "over_email_send_rate_limit" || /rate.?limit/.test(`${code} ${msg}`);
    const isSmtpOrProviderOutage =
      !isRateLimit &&
      ((status !== null && status >= 500) ||
        /smtp|error sending|unable to send|unexpected_failure|timeout|fetch failed/.test(`${code} ${msg}`));

    logger.warn("Password reset request failed", {
      reason: isRateLimit
        ? "RECOVERY_RATE_LIMITED"
        : isSmtpOrProviderOutage
          ? "RECOVERY_EMAIL_DELIVERY_FAILED"
          : "RECOVERY_REQUEST_FAILED",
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

  return {
    ok: true,
    message:
      "If an account exists for this email address, a password reset link will be sent.",
  };
}

export async function resetPasswordAction(formData: FormData): Promise<ActionResult> {
  if (!isPublicSupabaseConfigured()) {
    return { ok: false, message: "Sign-in is temporarily unavailable. Please try again shortly." };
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
  const verification = await verifyActiveRecoverySession(supabase);
  if (!verification.ok) {
    logger.warn("Password reset rejected", { reason: verification.reason });
    if (verification.reason === "ACCOUNT_STATUS_UNAVAILABLE") {
      return {
        ok: false,
        message: "Unable to verify your account status right now. Please try again.",
      };
    }
    if (verification.reason === "ACCOUNT_DISABLED") {
      await clearRecoveryCookies();
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      return {
        ok: false,
        message: "This account is disabled. Contact the administrator.",
      };
    }
    if (verification.reason !== "PASSWORD_LOGIN_SESSION") {
      await clearRecoveryCookies();
    }
    return {
      ok: false,
      message:
        "This reset link is invalid or has expired. Please request a new link.",
    };
  }

  // Claim nonce in-process before calling updateUser to block concurrent duplicate submissions.
  if (!claimRecoveryNonceLocally(verification.payload)) {
    logger.warn("Password reset rejected concurrent duplicate submission", {
      reason: "CONCURRENT_OR_REPLAYED",
    });
    return {
      ok: false,
      message:
        "This reset link is invalid or has expired. Please request a new link.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    releaseRecoveryNonceClaim(verification.payload);
    const code = String(error.code ?? "").toLowerCase();
    const msg = String(error.message ?? "").toLowerCase();
    if (code === "same_password" || /same.?password|different from the old/.test(`${code} ${msg}`)) {
      logger.warn("Password reset rejected same password", { reason: "SAME_PASSWORD" });
      return {
        ok: false,
        message: "Please choose a new password that is different from your current password.",
      };
    }
    if (code === "weak_password" || /weak|should be at least|password.*policy/.test(`${code} ${msg}`)) {
      logger.warn("Password reset rejected weak password", { reason: "WEAK_PASSWORD" });
      return {
        ok: false,
        message: "Password does not meet security requirements. Choose a stronger password.",
      };
    }
    logger.warn("Password reset failed", { reason: "PASSWORD_UPDATE_FAILED", code: error.code ?? null });
    const safe = toSafeClientError(new AppError("INTERNAL_ERROR"));
    return { ok: false, message: safe.message };
  }

  await clearRecoveryCookies();
  await clearSessionPolicyCookies();

  let globallyRevoked = false;
  for (let attempt = 0; attempt < 2 && !globallyRevoked; attempt += 1) {
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
      if (!signOutError) {
        globallyRevoked = true;
      }
    } catch {
      // Retry once below.
    }
  }
  if (!globallyRevoked) {
    try {
      const { isServiceRoleConfigured } = await import("@/lib/env/server");
      if (isServiceRoleConfigured()) {
        const { createServiceRoleClient } = await import("@/server/db/service-role-client");
        const admin = createServiceRoleClient();
        const { error: adminSignOutError } = await admin.auth.admin.signOut(
          verification.accessToken,
          "global",
        );
        globallyRevoked = !adminSignOutError;
      }
    } catch {
      // Fall through to local cookie clearing below.
    }
  }
  if (!globallyRevoked) {
    logger.warn("Global session revocation after password reset fell back to local signOut", {
      reason: "GLOBAL_SIGNOUT_FALLBACK",
    });
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  }

  await markRecoveryResetDoneCookie();

  return {
    ok: true,
    message: "Your password has been reset successfully. Please sign in with your new password.",
  };
}

export type ActiveAuthUserProbe =
  | { status: "authenticated"; userId: string }
  | { status: "unauthenticated"; userId: null }
  | { status: "transient" };

/**
 * Lightweight probe used by open protected tabs on focus/visibility to detect
 * when another tab in the same browser signed in as a different user or signed out.
 * Transient auth/network failures never trigger false reloads or sign-outs.
 */
export async function getCurrentAuthUserIdAction(): Promise<ActiveAuthUserProbe> {
  if (!isPublicSupabaseConfigured()) {
    return { status: "transient" };
  }
  try {
    const supabase = await createAuthenticatedServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) {
      const status = classifySessionProbeError(error);
      if (status === "unauthenticated" || status === "expired" || status === "revoked") {
        return { status: "unauthenticated", userId: null };
      }
      return { status: "transient" };
    }
    if (!user) {
      return { status: "unauthenticated", userId: null };
    }
    return { status: "authenticated", userId: user.id };
  } catch {
    return { status: "transient" };
  }
}
