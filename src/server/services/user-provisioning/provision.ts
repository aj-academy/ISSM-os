import "server-only";

import {
  AUTH_INVITE_ORPHAN_RECOVERY,
  classifyAuthInviteFailure,
} from "@/lib/auth/invite-delivery";
import { authInviteRedirectTo } from "@/lib/env/app-url";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import {
  dataClassColumnMissing,
  planInvitedUserDataClassAlignment,
  resolveStoredDataClass,
  type DataClass,
} from "@/lib/identity/data-class";
import type { OsModule } from "@/lib/modules/catalog";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

export { authInviteRedirectTo };
export {
  AUTH_INVITE_ORPHAN_RECOVERY,
  classifyAuthInviteFailure,
} from "@/lib/auth/invite-delivery";

export { userStatusForFaculty, userStatusForStudent } from "@/lib/people/account-status";

export type ProvisionedAuthUser = {
  id: string;
  email: string;
  reused: boolean;
  provisioned: boolean;
};

/**
 * How Auth identity was obtained — never includes passwords or links.
 * Fail-closed: invite email delivery failures do not create confirmed users.
 * Historical audits may still record INVITE_FALLBACK_NO_EMAIL from older builds.
 */
export type AuthIdentityDelivery = "INVITE_SENT" | "REUSED";

/** @deprecated Never returned after fail-closed invite hardening. Kept for audit history reads. */
export type LegacyAuthIdentityDelivery = AuthIdentityDelivery | "INVITE_FALLBACK_NO_EMAIL";

export type ProvisionedAuthIdentity = ProvisionedAuthUser & {
  delivery: AuthIdentityDelivery;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

type AuthInviteAdminError = {
  message?: string;
  code?: string;
  status?: number;
} | null;

async function sendAuthInviteEmail(input: {
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
  /** Absolute redirect override (e.g. Vendor Portal invite). */
  inviteRedirectTo?: string;
  requestTimeoutMs?: number;
}): Promise<{
  data: { user: { id: string } | null } | null;
  error: AuthInviteAdminError;
}> {
  const supabase = createServiceRoleClient(
    input.requestTimeoutMs ? { requestTimeoutMs: input.requestTimeoutMs } : undefined,
  );
  const invite = await supabase.auth.admin.inviteUserByEmail(input.email, {
    data: { full_name: input.fullName },
    redirectTo:
      input.inviteRedirectTo?.trim() ||
      authInviteRedirectTo(input.inviteRedirectModule ?? "ACADEMICS"),
  });
  return {
    data: invite.data,
    error: invite.error
      ? {
          message: invite.error.message,
          code: invite.error.code,
          status: invite.error.status,
        }
      : null,
  };
}

/**
 * never_activated: Auth identity exists but has never signed in (invite orphan risk).
 * activated: signed in at least once — safe to REUSE without re-invite.
 * unknown: cannot determine — must not REUSE; require resend or fail closed.
 */
async function getAuthActivationState(
  userId: string,
): Promise<"never_activated" | "activated" | "unknown"> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    logger.error("Auth getUserById failed during invite reuse check", {
      code: error?.code ?? "getUserById",
    });
    return "unknown";
  }
  const lastSignIn = data.user.last_sign_in_at;
  if (lastSignIn) return "activated";
  return "never_activated";
}

/**
 * Only verified activated Auth users may be REUSED without another invite.
 * never_activated / unknown must attempt the established resend-safe invite flow
 * (or fail closed on delivery/provider errors) so callers never grant membership
 * solely because the email already exists in Auth.
 */
async function reuseActivatedOrResendInvite(input: {
  authUserId: string;
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
  inviteRedirectTo?: string;
  phase: string;
}): Promise<ProvisionedAuthIdentity> {
  await waitForAppUser(input.authUserId, {
    failureCode: "AUTH_USER_SYNC_PENDING",
  });

  const activation = await getAuthActivationState(input.authUserId);
  if (activation === "activated") {
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const resend = await sendAuthInviteEmail({
    email: input.email,
    fullName: input.fullName,
    inviteRedirectModule: input.inviteRedirectModule,
    inviteRedirectTo: input.inviteRedirectTo,
  });
  if (resend.error) {
    throwInviteDeliveryOrProvisionFailure(resend.error, {
      orphanAuthUserId: input.authUserId,
      phase: input.phase,
    });
  }

  return {
    id: input.authUserId,
    email: input.email,
    reused: true,
    provisioned: false,
    delivery: "INVITE_SENT",
  };
}

/**
 * Re-sends a Supabase Auth invitation email for an unactivated staff account.
 * Fails closed on delivery errors without creating or modifying passwords.
 */
export async function sendStaffActivationInviteEmail(input: {
  userId: string;
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
}): Promise<void> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Staff invitation resend requires a configured Supabase service role.",
    );
  }
  const resend = await sendAuthInviteEmail({
    email: input.email,
    fullName: input.fullName,
    inviteRedirectModule: input.inviteRedirectModule ?? "ACADEMICS",
  });
  if (resend.error) {
    throwInviteDeliveryOrProvisionFailure(resend.error, {
      orphanAuthUserId: input.userId,
      phase: "staff_invite_resend",
    });
  }
}

function throwInviteDeliveryOrProvisionFailure(
  error: AuthInviteAdminError,
  context: {
    orphanAuthUserId?: string | null;
    phase: string;
    failureClass?: ReturnType<typeof classifyAuthInviteFailure>;
  },
): never {
  const failureClass = context.failureClass ?? classifyAuthInviteFailure(error);
  const orphanId = context.orphanAuthUserId ?? null;

  if (failureClass === "delivery_blocked") {
    logger.error("Auth invite delivery blocked; refusing silent createUser fallback", {
      code: error?.code ?? "invite_delivery",
      phase: context.phase,
      orphan: Boolean(orphanId),
    });
    throw new AppError(
      "INTERNAL_ERROR",
      orphanId
        ? "Invitation email could not be delivered. No Admissions or platform access was granted. An Auth identity may already exist for this email — fix Supabase Auth SMTP, then retry the invite (resend). The application will not delete Auth users automatically."
        : "Invitation email could not be delivered. No account or access was created. Verify Supabase Auth SMTP (not application EMAIL_PROVIDER), then retry the invite.",
      {
        fieldErrors: {
          failureCode: "INVITE_EMAIL_DELIVERY_FAILED",
          recovery: "RETRY_INVITE_AFTER_AUTH_SMTP",
          orphanAuthMayExist: orphanId ? "true" : "false",
          // Never put raw provider messages or secrets in fieldErrors.
          recoveryGuide: AUTH_INVITE_ORPHAN_RECOVERY,
        },
      },
    );
  }

  logger.error("Auth invite provision failed", {
    code: error?.code ?? "invite",
    phase: context.phase,
  });
  throw new AppError("INTERNAL_ERROR", "The account could not be provisioned.", {
    fieldErrors: {
      failureCode: "INVITE_PROVISION_FAILED",
      orphanAuthMayExist: orphanId ? "true" : "false",
    },
  });
}

const STUDENT_INVITE_COOLDOWN_MS = 5 * 60 * 1000;
const STUDENT_AUTH_DISPATCH_TIMEOUT_MS = 25_000;

function isWithinInviteCooldown(sentAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!sentAt) return false;
  const parsedMs = Date.parse(sentAt);
  if (!Number.isFinite(parsedMs)) return false;
  const elapsed = nowMs - parsedMs;
  return elapsed >= 0 && elapsed < STUDENT_INVITE_COOLDOWN_MS;
}

async function sendAuthRecoveryEmail(input: {
  email: string;
  inviteRedirectModule?: OsModule;
  inviteRedirectTo?: string;
  requestTimeoutMs?: number;
}): Promise<{ error: AuthInviteAdminError }> {
  const supabase = createServiceRoleClient(
    input.requestTimeoutMs ? { requestTimeoutMs: input.requestTimeoutMs } : undefined,
  );
  const { error } = await supabase.auth.resetPasswordForEmail(input.email, {
    redirectTo:
      input.inviteRedirectTo?.trim() ||
      authInviteRedirectTo(input.inviteRedirectModule ?? "ACADEMICS"),
  });
  return {
    error: error
      ? {
          message: error.message,
          code: error.code,
          status: error.status,
        }
      : null,
  };
}

type StudentAuthState =
  | { kind: "activated" }
  | { kind: "unconfirmed_invitee"; lastSentAt: string | null }
  | { kind: "confirmed_never_signed_in"; lastSentAt: string | null }
  | { kind: "unknown" };

/**
 * Distinguishes unconfirmed invite recipients, confirmed accounts that have
 * never signed in, activated users, and indeterminate/inconsistent Auth states.
 * Never treats last_sign_in_at alone as proof of confirmed activation.
 */
async function inspectStudentAuthState(
  userId: string,
  expectedEmail: string,
): Promise<StudentAuthState> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    logger.error("Auth getUserById failed during student provisioning check", {
      code: error?.code ?? "getUserById",
    });
    return { kind: "unknown" };
  }

  const authEmail = data.user.email ? normalizeEmail(data.user.email) : "";
  if (authEmail && authEmail !== normalizeEmail(expectedEmail)) {
    logger.error("Auth user email mismatch during student provisioning check", {
      code: "EMAIL_MISMATCH",
    });
    return { kind: "unknown" };
  }

  const isConfirmed = Boolean(data.user.email_confirmed_at || data.user.confirmed_at);
  const hasSignedIn = Boolean(data.user.last_sign_in_at);

  if (isConfirmed && hasSignedIn) {
    return { kind: "activated" };
  }
  if (!isConfirmed && hasSignedIn) {
    return { kind: "unknown" };
  }
  if (isConfirmed && !hasSignedIn) {
    return {
      kind: "confirmed_never_signed_in",
      lastSentAt: data.user.recovery_sent_at ?? null,
    };
  }
  return {
    kind: "unconfirmed_invitee",
    lastSentAt: data.user.invited_at ?? null,
  };
}

async function assertAppUserInInstitution(userId: string, institutionId: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, institution_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    logger.error("App user institution check failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError(
      "INTERNAL_ERROR",
      "AUTH_USER_SYNC_PENDING: Auth user exists but the application user record is not ready yet. Retry shortly.",
      { fieldErrors: { failureCode: "AUTH_USER_SYNC_PENDING", resolvedUserId: userId } },
    );
  }
  if (data.institution_id && String(data.institution_id) !== institutionId) {
    throw new AppError(
      "CONFLICT",
      "An account already exists for this email in another institution.",
    );
  }
}

const STUDENT_INVITE_LEASE_TTL_SECONDS = 90;
const STUDENT_INVITE_COOLDOWN_SECONDS = Math.floor(STUDENT_INVITE_COOLDOWN_MS / 1000);
const STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS = 90;

type StudentLeaseReclaimSource = "EXPIRED_IN_FLIGHT" | "AMBIGUOUS" | "SENT" | "FAILED" | null;

function parseReclaimSource(value: unknown): StudentLeaseReclaimSource {
  if (
    value === "EXPIRED_IN_FLIGHT" ||
    value === "AMBIGUOUS" ||
    value === "SENT" ||
    value === "FAILED"
  ) {
    return value;
  }
  return null;
}

function isAmbiguousDeliveryError(error: AuthInviteAdminError): boolean {
  if (!error) return true;
  const status = error.status ?? null;
  const code = String(error.code ?? "").toLowerCase();
  const message = String(error.message ?? "").toLowerCase();

  if (
    (status !== null && status >= 400 && status < 500) ||
    code === "email_address_invalid" ||
    code === "over_email_send_rate_limit" ||
    code === "email_exists" ||
    /smtp|email.*(not|un)\s*configured|econnrefused|already|invalid/.test(message)
  ) {
    return false;
  }

  return (
    status === null ||
    status >= 500 ||
    /auth_request_timeout|abort|timeout|timed out|econnreset|socket|fetch failed|network/.test(
      message,
    )
  );
}

function extractCaughtDeliveryError(caughtError: unknown): AuthInviteAdminError {
  if (caughtError instanceof Error) {
    const isAbort =
      caughtError.name === "AbortError" ||
      caughtError.name === "TimeoutError" ||
      caughtError.message.includes("AUTH_REQUEST_TIMEOUT");
    return {
      message: isAbort ? "AUTH_REQUEST_TIMEOUT: Auth request timed out" : caughtError.message,
      code: isAbort ? "AUTH_REQUEST_TIMEOUT" : caughtError.name,
    };
  }
  return { message: "fetch failed", code: "AUTH_REQUEST_FAILED" };
}

function wasDispatchedDuringOrAfterClaim(
  lastSentAt: string | null | undefined,
  reclaimedFrom: StudentLeaseReclaimSource,
  previousUpdatedAt: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!lastSentAt) return false;
  if (isWithinInviteCooldown(lastSentAt, nowMs)) return true;
  if (reclaimedFrom !== "EXPIRED_IN_FLIGHT" && reclaimedFrom !== "AMBIGUOUS") {
    return false;
  }
  const sentMs = Date.parse(lastSentAt);
  const prevMs = previousUpdatedAt ? Date.parse(previousUpdatedAt) : NaN;
  if (Number.isFinite(sentMs) && Number.isFinite(prevMs)) {
    return sentMs >= prevMs - 5_000;
  }
  return false;
}

type StudentInviteLeaseClaimed = {
  outcome: "CLAIMED";
  leaseToken: string;
  reclaimedFrom: StudentLeaseReclaimSource;
  previousUpdatedAt: string | null;
};

type StudentInviteLeaseClaimResult =
  | StudentInviteLeaseClaimed
  | { outcome: "IN_FLIGHT"; retryAfterSeconds: number }
  | { outcome: "AMBIGUOUS_HOLD"; retryAfterSeconds: number }
  | { outcome: "COOLDOWN_ACTIVE"; retryAfterSeconds: number };

async function claimStudentInviteLease(
  institutionId: string,
  normalizedEmail: string,
): Promise<StudentInviteLeaseClaimResult> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.rpc("claim_student_auth_invite_lease", {
    p_institution_id: institutionId,
    p_normalized_email: normalizedEmail,
    p_lease_ttl_seconds: STUDENT_INVITE_LEASE_TTL_SECONDS,
  });

  if (error) {
    logger.error("Student invite lease claim failed", {
      code: error.code ?? "lease_claim",
    });
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to acquire student invitation dispatch lock. No invitation was sent.",
      { fieldErrors: { failureCode: "INVITE_LEASE_UNAVAILABLE" } },
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as {
    outcome?: string;
    lease_token?: string | null;
    retry_after_seconds?: number | null;
    reclaimed_from?: string | null;
    previous_updated_at?: string | null;
  } | null;

  const retryAfterSeconds = Math.max(1, Number(row?.retry_after_seconds ?? 1) || 1);

  if (row?.outcome === "CLAIMED" && row.lease_token) {
    return {
      outcome: "CLAIMED",
      leaseToken: String(row.lease_token),
      reclaimedFrom: parseReclaimSource(row.reclaimed_from),
      previousUpdatedAt: row.previous_updated_at ? String(row.previous_updated_at) : null,
    };
  }
  if (row?.outcome === "COOLDOWN_ACTIVE") {
    return { outcome: "COOLDOWN_ACTIVE", retryAfterSeconds };
  }
  if (row?.outcome === "AMBIGUOUS_HOLD") {
    return { outcome: "AMBIGUOUS_HOLD", retryAfterSeconds };
  }
  if (row?.outcome === "IN_FLIGHT") {
    return { outcome: "IN_FLIGHT", retryAfterSeconds };
  }

  logger.error("Student invite lease claim returned unexpected outcome", {
    code: "INVITE_LEASE_INVALID_RESPONSE",
  });
  throw new AppError(
    "INTERNAL_ERROR",
    "Unable to acquire student invitation dispatch lock. No invitation was sent.",
    { fieldErrors: { failureCode: "INVITE_LEASE_UNAVAILABLE" } },
  );
}

async function finalizeStudentInviteLease(
  institutionId: string,
  normalizedEmail: string,
  leaseToken: string,
  outcome: "SENT" | "FAILED" | "AMBIGUOUS",
  cooldownSeconds: number,
) {
  try {
    const supabase = createServiceRoleClient();
    const { error } = await supabase.rpc("finalize_student_auth_invite_lease", {
      p_institution_id: institutionId,
      p_normalized_email: normalizedEmail,
      p_lease_token: leaseToken,
      p_outcome: outcome,
      p_cooldown_seconds: cooldownSeconds,
    });
    if (error) {
      logger.error("Student invite lease finalize failed", {
        code: error.code ?? "lease_finalize",
        outcome,
      });
    }
  } catch (err) {
    logger.error("Student invite lease finalize threw unexpectedly", {
      code: err instanceof Error ? err.name : "lease_finalize_err",
      outcome,
    });
  }
}

function throwBlockedByStudentLease(
  claim: Extract<StudentInviteLeaseClaimResult, { outcome: "IN_FLIGHT" | "AMBIGUOUS_HOLD" }>,
): never {
  if (claim.outcome === "AMBIGUOUS_HOLD") {
    throw new AppError(
      "CONFLICT",
      "A previous invitation attempt had an uncertain delivery status. Wait briefly before retrying to avoid duplicate invitations.",
      {
        fieldErrors: {
          failureCode: "INVITE_DELIVERY_STATUS_AMBIGUOUS",
          retryAfterSeconds: String(claim.retryAfterSeconds),
        },
      },
    );
  }
  throw new AppError(
    "CONFLICT",
    "A student invitation request is already in progress for this email. Wait a moment before retrying.",
    {
      fieldErrors: {
        failureCode: "INVITE_IN_FLIGHT",
        retryAfterSeconds: String(claim.retryAfterSeconds),
      },
    },
  );
}

function throwUnresolvedAmbiguousDelivery(): never {
  throw new AppError(
    "CONFLICT",
    "The previous student invitation attempt ended with an uncertain delivery outcome and could not be confirmed in Auth. Verify delivery before manually retrying.",
    {
      fieldErrors: {
        failureCode: "INVITE_DELIVERY_AMBIGUOUS_UNRESOLVED",
      },
    },
  );
}

/**
 * Executes inside an already-claimed lease: re-reads authoritative Auth state
 * so stale pre-claim snapshots never drive duplicate dispatch, resolves recent
 * ambiguous/unfinalized successes as REUSED, refuses auto-retry of unresolved
 * ambiguous attempts, and dispatches with bounded 25s abortable transport.
 */
async function executeClaimedStudentExistingDispatch(input: {
  claim: StudentInviteLeaseClaimed;
  institutionId: string;
  authUserId: string;
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
  inviteRedirectTo?: string;
}): Promise<ProvisionedAuthIdentity> {
  const normalized = normalizeEmail(input.email);
  const { claim } = input;
  const preserveAmbiguity = claim.reclaimedFrom === "AMBIGUOUS";

  const releaseOnPreDispatchAbort = async () => {
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      preserveAmbiguity ? "AMBIGUOUS" : "FAILED",
      preserveAmbiguity ? STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS : 0,
    );
  };

  let freshState: StudentAuthState;
  try {
    freshState = await inspectStudentAuthState(input.authUserId, input.email);
  } catch (err) {
    await releaseOnPreDispatchAbort();
    throw err;
  }

  if (freshState.kind === "unknown") {
    await releaseOnPreDispatchAbort();
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to verify student account activation state. No invitation was sent.",
      { fieldErrors: { failureCode: "AUTH_ACTIVATION_STATE_UNKNOWN" } },
    );
  }

  if (freshState.kind === "activated") {
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      "SENT",
      STUDENT_INVITE_COOLDOWN_SECONDS,
    );
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  if (
    wasDispatchedDuringOrAfterClaim(
      freshState.lastSentAt,
      claim.reclaimedFrom,
      claim.previousUpdatedAt,
    )
  ) {
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      "SENT",
      STUDENT_INVITE_COOLDOWN_SECONDS,
    );
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  if (preserveAmbiguity) {
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      "AMBIGUOUS",
      STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS,
    );
    throwUnresolvedAmbiguousDelivery();
  }

  const phase =
    freshState.kind === "confirmed_never_signed_in"
      ? "student_confirmed_recovery"
      : "student_unconfirmed_reinvite";

  let result: { error: AuthInviteAdminError };
  try {
    if (freshState.kind === "confirmed_never_signed_in") {
      result = await sendAuthRecoveryEmail({
        email: input.email,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        requestTimeoutMs: STUDENT_AUTH_DISPATCH_TIMEOUT_MS,
      });
    } else {
      const resend = await sendAuthInviteEmail({
        email: input.email,
        fullName: input.fullName,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        requestTimeoutMs: STUDENT_AUTH_DISPATCH_TIMEOUT_MS,
      });
      result = { error: resend.error };
    }
  } catch (caughtError) {
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      "AMBIGUOUS",
      STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS,
    );
    if (caughtError instanceof AppError) {
      throw caughtError;
    }
    throwInviteDeliveryOrProvisionFailure(extractCaughtDeliveryError(caughtError), {
      orphanAuthUserId: input.authUserId,
      phase,
    });
  }

  if (result.error) {
    const ambiguous = isAmbiguousDeliveryError(result.error);
    await finalizeStudentInviteLease(
      input.institutionId,
      normalized,
      claim.leaseToken,
      ambiguous ? "AMBIGUOUS" : "FAILED",
      ambiguous ? STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS : 0,
    );
    throwInviteDeliveryOrProvisionFailure(result.error, {
      orphanAuthUserId: input.authUserId,
      phase,
    });
  }

  await finalizeStudentInviteLease(
    input.institutionId,
    normalized,
    claim.leaseToken,
    "SENT",
    STUDENT_INVITE_COOLDOWN_SECONDS,
  );

  return {
    id: input.authUserId,
    email: input.email,
    reused: true,
    provisioned: false,
    delivery: "INVITE_SENT",
  };
}

async function reconcileExistingStudentAuthUser(input: {
  authUserId: string;
  email: string;
  fullName: string;
  institutionId: string;
  inviteRedirectModule?: OsModule;
  inviteRedirectTo?: string;
  /**
   * Academic Enrol & Activate recovery: Auth invite may already have succeeded
   * while later academic persistence failed. Reuse the existing identity and
   * never auto-resend invite/recovery email on retry.
   */
  reuseInvitedWithoutResend?: boolean;
  /** Revalidate caller-specific identity boundaries before reusing an existing account. */
  validateExistingIdentity?: (userId: string) => Promise<void>;
}): Promise<ProvisionedAuthIdentity> {
  await waitForAppUser(input.authUserId, {
    failureCode: "AUTH_USER_SYNC_PENDING",
  });
  await assertAppUserInInstitution(input.authUserId, input.institutionId);
  await input.validateExistingIdentity?.(input.authUserId);

  const preCheck = await inspectStudentAuthState(input.authUserId, input.email);
  if (preCheck.kind === "unknown") {
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to verify student account activation state. No invitation was sent.",
      { fieldErrors: { failureCode: "AUTH_ACTIVATION_STATE_UNKNOWN" } },
    );
  }
  if (preCheck.kind === "activated") {
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  // Partial-activation recovery: invitation already dispatched (or Auth row
  // already exists for this student). Academic retries must not send another
  // email; password setup remains with the owner via the original invite.
  if (input.reuseInvitedWithoutResend) {
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const normalized = normalizeEmail(input.email);
  const claim = await claimStudentInviteLease(input.institutionId, normalized);
  if (claim.outcome === "IN_FLIGHT" || claim.outcome === "AMBIGUOUS_HOLD") {
    throwBlockedByStudentLease(claim);
  }
  if (claim.outcome === "COOLDOWN_ACTIVE") {
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  return executeClaimedStudentExistingDispatch({
    claim,
    institutionId: input.institutionId,
    authUserId: input.authUserId,
    email: input.email,
    fullName: input.fullName,
    inviteRedirectModule: input.inviteRedirectModule,
    inviteRedirectTo: input.inviteRedirectTo,
  });
}

/**
 * Ensures Auth + public.users exist for an email without assigning platform roles
 * or module access. Used by Admissions staff invite (membership grants ADMISSIONS).
 * Never creates passwords.
 */
export async function ensureAuthAppUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
  /** Skip invite and reconcile this known Auth/app user id (orphan recovery). */
  existingUserId?: string | null;
  /**
   * Module context for invite email password-setup redirect.
   * Defaults to ACADEMICS for academic People provisioning.
   */
  inviteRedirectModule?: OsModule;
  /** Absolute redirect override (Vendor Portal invites). */
  inviteRedirectTo?: string;
  /**
   * When true (student provisioning), inspect Auth confirmation + sign-in state
   * before reusing an existing application user so unactivated students are invited.
   */
  verifyExistingActivation?: boolean;
  /**
   * When true with verifyExistingActivation, reuse an existing invited Auth user
   * without claiming a lease or dispatching another invite/recovery email.
   * Used by Academics Enrol & Activate after a prior invite succeeded.
   */
  reuseInvitedWithoutResend?: boolean;
  /** Revalidate caller-specific identity boundaries before reusing an existing account. */
  validateExistingIdentity?: (userId: string) => Promise<void>;
  /** Bulk student import: create unconfirmed Auth user without sending an invitation email. */
  skipInviteEmail?: boolean;
}): Promise<ProvisionedAuthIdentity> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "User provisioning requires a configured development Supabase project.",
    );
  }

  const email = normalizeEmail(input.email);
  if (!email) {
    throw new AppError("VALIDATION_ERROR", "Email is required to provision an account.");
  }

  if (input.existingUserId) {
    if (input.verifyExistingActivation) {
      return reconcileExistingStudentAuthUser({
        authUserId: input.existingUserId,
        email,
        fullName: input.fullName,
        institutionId: input.institutionId,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
        validateExistingIdentity: input.validateExistingIdentity,
      });
    }
    await waitForAppUser(input.existingUserId, {
      failureCode: "AUTH_USER_SYNC_PENDING",
    });
    return {
      id: input.existingUserId,
      email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const existingApp = await findAppUserByEmail(input.institutionId, email);
  if (existingApp) {
    if (input.verifyExistingActivation) {
      return reconcileExistingStudentAuthUser({
        authUserId: existingApp.id,
        email: existingApp.email,
        fullName: input.fullName,
        institutionId: input.institutionId,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
        validateExistingIdentity: input.validateExistingIdentity,
      });
    }
    return {
      id: existingApp.id,
      email: existingApp.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const existingAuthId = await findAuthUserIdByEmail(email);
  if (existingAuthId) {
    const synced = await findAppUserByEmail(input.institutionId, email);
    if (synced && synced.id !== existingAuthId) {
      throw new AppError(
        "CONFLICT",
        "An account already exists for this email in a conflicting identity state.",
      );
    }

    if (input.verifyExistingActivation) {
      return reconcileExistingStudentAuthUser({
        authUserId: existingAuthId,
        email,
        fullName: input.fullName,
        institutionId: input.institutionId,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
        validateExistingIdentity: input.validateExistingIdentity,
      });
    }

    // Orphan / never-activated / unknown Auth users must not silently become REUSED.
    return reuseActivatedOrResendInvite({
      authUserId: existingAuthId,
      email,
      fullName: input.fullName,
      inviteRedirectModule: input.inviteRedirectModule,
      inviteRedirectTo: input.inviteRedirectTo,
      phase: "resend_never_activated",
    });
  }

  if (input.skipInviteEmail) {
    const supabase = createServiceRoleClient({ requestTimeoutMs: STUDENT_AUTH_DISPATCH_TIMEOUT_MS });
    const { data: created, error: createError } = await supabase.auth.admin.createUser({
      email,
      email_confirm: false,
      user_metadata: { full_name: input.fullName },
    });
    if (createError || !created?.user) {
      logger.error("Uninvited student auth create failed", { code: createError?.code ?? "create" });
      throw new AppError("INTERNAL_ERROR", "Student account could not be initialized.");
    }
    const userId = created.user.id;
    await waitForAppUser(userId, { failureCode: "AUTH_USER_SYNC_PENDING" });
    return { id: userId, email, reused: false, provisioned: true, delivery: "REUSED" };
  }

  let initialClaim: StudentInviteLeaseClaimed | null = null;
  if (input.verifyExistingActivation) {
    const claim = await claimStudentInviteLease(input.institutionId, email);
    if (claim.outcome === "IN_FLIGHT" || claim.outcome === "AMBIGUOUS_HOLD") {
      throwBlockedByStudentLease(claim);
    }
    if (claim.outcome === "COOLDOWN_ACTIVE") {
      const racedApp = await findAppUserByEmail(input.institutionId, email);
      if (racedApp) {
        return reconcileExistingStudentAuthUser({
          authUserId: racedApp.id,
          email: racedApp.email,
          fullName: input.fullName,
          institutionId: input.institutionId,
          inviteRedirectModule: input.inviteRedirectModule,
          inviteRedirectTo: input.inviteRedirectTo,
          reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
          validateExistingIdentity: input.validateExistingIdentity,
        });
      }
      const racedAuthId = await findAuthUserIdByEmail(email);
      if (racedAuthId) {
        return reconcileExistingStudentAuthUser({
          authUserId: racedAuthId,
          email,
          fullName: input.fullName,
          institutionId: input.institutionId,
          inviteRedirectModule: input.inviteRedirectModule,
          inviteRedirectTo: input.inviteRedirectTo,
          reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
          validateExistingIdentity: input.validateExistingIdentity,
        });
      }
      throw new AppError(
        "CONFLICT",
        "A student invitation was already recently dispatched for this email. Wait before retrying.",
        {
          fieldErrors: {
            failureCode: "INVITE_COOLDOWN_ACTIVE",
            retryAfterSeconds: String(claim.retryAfterSeconds),
          },
        },
      );
    }
    initialClaim = claim;

    // Post-claim authoritative reconciliation inside the lease before dispatching any initial email.
    let postClaimApp: Awaited<ReturnType<typeof findAppUserByEmail>> = null;
    let postClaimAuthId: string | null = null;
    try {
      postClaimApp = await findAppUserByEmail(input.institutionId, email);
      postClaimAuthId = postClaimApp?.id ?? (await findAuthUserIdByEmail(email));
    } catch (lookupErr) {
      const preserveAmbiguity = initialClaim.reclaimedFrom === "AMBIGUOUS";
      await finalizeStudentInviteLease(
        input.institutionId,
        email,
        initialClaim.leaseToken,
        preserveAmbiguity ? "AMBIGUOUS" : "FAILED",
        preserveAmbiguity ? STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS : 0,
      );
      throw lookupErr;
    }

    if (postClaimAuthId) {
      try {
        await waitForAppUser(postClaimAuthId, {
          failureCode: "AUTH_USER_SYNC_PENDING",
        });
        await assertAppUserInInstitution(postClaimAuthId, input.institutionId);
        await input.validateExistingIdentity?.(postClaimAuthId);
      } catch (preError) {
        const preserveAmbiguity =
          initialClaim.reclaimedFrom === "AMBIGUOUS" &&
          preError instanceof AppError &&
          preError.fieldErrors?.failureCode === "AUTH_USER_SYNC_PENDING";
        await finalizeStudentInviteLease(
          input.institutionId,
          email,
          initialClaim.leaseToken,
          preserveAmbiguity ? "AMBIGUOUS" : "FAILED",
          preserveAmbiguity ? STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS : 0,
        );
        throw preError;
      }

      return executeClaimedStudentExistingDispatch({
        claim: initialClaim,
        institutionId: input.institutionId,
        authUserId: postClaimAuthId,
        email: postClaimApp?.email ?? email,
        fullName: input.fullName,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
      });
    }

    if (initialClaim.reclaimedFrom === "AMBIGUOUS") {
      await finalizeStudentInviteLease(
        input.institutionId,
        email,
        initialClaim.leaseToken,
        "AMBIGUOUS",
        STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS,
      );
      throwUnresolvedAmbiguousDelivery();
    }
  }

  let invite: Awaited<ReturnType<typeof sendAuthInviteEmail>>;
  try {
    invite = await sendAuthInviteEmail({
      email,
      fullName: input.fullName,
      inviteRedirectModule: input.inviteRedirectModule,
      inviteRedirectTo: input.inviteRedirectTo,
      ...(input.verifyExistingActivation
        ? { requestTimeoutMs: STUDENT_AUTH_DISPATCH_TIMEOUT_MS }
        : {}),
    });
  } catch (caughtError) {
    if (initialClaim) {
      await finalizeStudentInviteLease(
        input.institutionId,
        email,
        initialClaim.leaseToken,
        "AMBIGUOUS",
        STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS,
      );
    }
    if (caughtError instanceof AppError) {
      throw caughtError;
    }
    throwInviteDeliveryOrProvisionFailure(extractCaughtDeliveryError(caughtError), {
      orphanAuthUserId: null,
      phase: "initial_invite",
    });
  }
  const data = invite.data;
  const error = invite.error;
  const delivery: AuthIdentityDelivery = "INVITE_SENT";

  if (error || !data?.user) {
    logger.error("Auth invite failed", { code: error?.code ?? "invite" });
    const failureClass = classifyAuthInviteFailure(error);
    const partialUserId = data?.user?.id ?? (await findAuthUserIdByEmail(email));

    if (failureClass === "already_exists") {
      if (initialClaim) {
        await finalizeStudentInviteLease(
          input.institutionId,
          email,
          initialClaim.leaseToken,
          "FAILED",
          0,
        );
      }
      // Lookup miss then already_exists: never REUSE solely because the email exists.
      // Require verified activation; otherwise resend-safe invite or fail closed.
      const recoveredId =
        (await findAppUserByEmail(input.institutionId, email))?.id ??
        partialUserId ??
        (await findAuthUserIdByEmail(email));
      if (!recoveredId) {
        throw new AppError("CONFLICT", "An account already exists for this email.");
      }
      const synced = await findAppUserByEmail(input.institutionId, email);
      if (synced && synced.id !== recoveredId) {
        throw new AppError(
          "CONFLICT",
          "An account already exists for this email in a conflicting identity state.",
        );
      }
      if (input.verifyExistingActivation) {
        return reconcileExistingStudentAuthUser({
          authUserId: recoveredId,
          email,
          fullName: input.fullName,
          institutionId: input.institutionId,
          inviteRedirectModule: input.inviteRedirectModule,
          inviteRedirectTo: input.inviteRedirectTo,
          reuseInvitedWithoutResend: input.reuseInvitedWithoutResend,
          validateExistingIdentity: input.validateExistingIdentity,
        });
      }
      return reuseActivatedOrResendInvite({
        authUserId: recoveredId,
        email,
        fullName: input.fullName,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        phase: "already_exists_activation_gate",
      });
    }

    if (initialClaim) {
      const ambiguous = isAmbiguousDeliveryError(error);
      await finalizeStudentInviteLease(
        input.institutionId,
        email,
        initialClaim.leaseToken,
        ambiguous ? "AMBIGUOUS" : "FAILED",
        ambiguous ? STUDENT_INVITE_AMBIGUOUS_HOLD_SECONDS : 0,
      );
    }

    // Fail-closed: never createUser(email_confirm) and never return an identity to
    // callers that would assign membership after a delivery/transport failure.
    throwInviteDeliveryOrProvisionFailure(error, {
      orphanAuthUserId: partialUserId,
      phase: "initial_invite",
      failureClass,
    });
  }

  const userId = data.user!.id;
  if (initialClaim) {
    await finalizeStudentInviteLease(
      input.institutionId,
      email,
      initialClaim.leaseToken,
      "SENT",
      STUDENT_INVITE_COOLDOWN_SECONDS,
    );
  }
  try {
    await waitForAppUser(userId, { failureCode: "AUTH_USER_SYNC_PENDING" });
  } catch (waitError) {
    if (waitError instanceof AppError) {
      throw new AppError(waitError.code, waitError.safeMessage, {
        fieldErrors: {
          ...(waitError.fieldErrors ?? {}),
          resolvedUserId: userId,
          authProvisioned: "true",
        },
        cause: waitError,
      });
    }
    throw waitError;
  }

  return { id: userId, email, reused: false, provisioned: true, delivery };
}

/**
 * Load a user's stored REAL / TEST / UNKNOWN classification.
 * Degrades cleanly if the database has not yet applied the data_class column.
 */
export async function loadUserDataClass(userId: string): Promise<DataClass> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("users")
    .select("data_class")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    if (dataClassColumnMissing(error)) {
      return "UNKNOWN";
    }
    logger.error("User data_class lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to verify user classification.");
  }
  return resolveStoredDataClass(data?.data_class);
}

/**
 * Enrolls a verified TEST user into the invoking TEST actor's verified TEST data scopes
 * so invited developer TEST staff can access authorized developer TEST data without
 * weakening REAL / TEST isolation. Never touches REAL scopes.
 */
async function syncTestActorScopeMemberships(
  targetUserId: string,
  actorScopeIds: readonly string[],
) {
  const uniqueIds = [...new Set(actorScopeIds.filter(Boolean))];
  if (uniqueIds.length === 0) return;

  const supabase = createServiceRoleClient();
  const { data: verifiedTestScopes, error: scopeLookupError } = await supabase
    .from("data_scopes")
    .select("id")
    .eq("kind", "TEST")
    .in("id", uniqueIds);

  if (scopeLookupError) {
    const code = scopeLookupError.code ?? "";
    if (code === "42P01" || code === "PGRST205") {
      return;
    }
    logger.error("TEST data_scopes lookup failed during staff provisioning", {
      code: scopeLookupError.code,
    });
    throw new AppError("INTERNAL_ERROR", "Unable to synchronize TEST data scope access.");
  }

  const rows = (verifiedTestScopes ?? []).map((scope) => ({
    scope_id: String(scope.id),
    user_id: targetUserId,
  }));
  if (rows.length === 0) return;

  const { error: upsertError } = await supabase
    .from("data_scope_memberships")
    .upsert(rows, { onConflict: "scope_id,user_id", ignoreDuplicates: true });

  if (upsertError) {
    const code = upsertError.code ?? "";
    if (code === "42P01" || code === "PGRST205") {
      return;
    }
    logger.error("TEST data_scope_memberships sync failed during staff provisioning", {
      code: upsertError.code,
    });
    throw new AppError("INTERNAL_ERROR", "Unable to synchronize TEST data scope access.");
  }
}

/**
 * Shared canonical REAL / TEST user classification helper backed by
 * `public.classify_user_data_class`. Used by Global Super Admin and Academics
 * provisioning paths so newly created eligible users are classified before
 * dependent scoped operations and access grants.
 */
export async function alignProvisionedUserDataClass(input: {
  actorUserId?: string;
  actorDataClass?: DataClass;
  targetUserId: string;
  targetEmail: string;
  newlyProvisioned?: boolean;
  onlyPromoteNewlyProvisioned?: boolean;
  realReason?: string;
  testReason?: string;
  actorScopeIds?: readonly string[];
}): Promise<DataClass> {
  const actorDataClass =
    input.actorDataClass ??
    (input.actorUserId ? await loadUserDataClass(input.actorUserId) : "UNKNOWN");
  const targetDataClass = await loadUserDataClass(input.targetUserId);

  const plan = planInvitedUserDataClassAlignment({
    actorDataClass,
    targetDataClass,
    targetEmail: input.targetEmail,
    newlyProvisioned: input.newlyProvisioned,
    onlyPromoteNewlyProvisioned: input.onlyPromoteNewlyProvisioned,
    realReason: input.realReason,
    testReason: input.testReason,
  });

  if (plan.kind === "reject") {
    throw new AppError(plan.code, plan.message);
  }

  if (plan.kind === "noop") {
    if (actorDataClass === "TEST" && targetDataClass === "TEST" && input.actorScopeIds?.length) {
      await syncTestActorScopeMemberships(input.targetUserId, input.actorScopeIds);
    }
    return targetDataClass;
  }

  const supabase = createServiceRoleClient();
  const { error } = await supabase.rpc("classify_user_data_class", {
    p_user_id: input.targetUserId,
    p_data_class: plan.dataClass,
    p_evidence: plan.evidence,
    p_reason: plan.reason,
  });

  if (error) {
    const code = error.code ?? "";
    if (code === "42883" || code === "PGRST202") {
      logger.warn("classify_user_data_class RPC not found during user provisioning");
      return targetDataClass;
    }
    logger.error("Failed to classify provisioned user data_class", {
      code: error.code,
      targetDataClass: plan.dataClass,
    });
    throw new AppError("INTERNAL_ERROR", "Unable to finalize user classification. Please retry.");
  }

  if (plan.dataClass === "TEST" && input.actorScopeIds?.length) {
    await syncTestActorScopeMemberships(input.targetUserId, input.actorScopeIds);
  }

  return plan.dataClass;
}

/**
 * Idempotent Auth provisioning for Students / Faculty.
 * Never creates default passwords. Never invites twice when an account already exists.
 * Reuses public.users when present; reconciles auth.users → public.users when needed.
 */
export async function provisionAuthUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
  role: RoleCode;
  actorUserId: string;
  /** Skip invite and reconcile this known Auth/app user id (orphan recovery). */
  existingUserId?: string | null;
  inviteRedirectModule?: OsModule;
  /**
   * Academics Enrol & Activate: after Auth invite already succeeded, retry
   * academic persistence without automatically resending the invitation.
   */
  reuseInvitedWithoutResend?: boolean;
  /** Revalidate caller-specific identity boundaries before reusing an existing account. */
  validateExistingIdentity?: (userId: string) => Promise<void>;
  /** Optional verified TEST data scope IDs owned/held by a TEST actor for TEST staff alignment. */
  actorScopeIds?: readonly string[];
  /** Bulk student import: create unconfirmed Auth user without sending an invitation email. */
  skipInviteEmail?: boolean;
}): Promise<ProvisionedAuthIdentity> {
  const identity = await ensureAuthAppUser({
    email: input.email,
    fullName: input.fullName,
    institutionId: input.institutionId,
    existingUserId: input.existingUserId,
    inviteRedirectModule: input.inviteRedirectModule,
    verifyExistingActivation: input.role === "STUDENT",
    reuseInvitedWithoutResend: input.reuseInvitedWithoutResend || input.skipInviteEmail,
    validateExistingIdentity: input.validateExistingIdentity,
    skipInviteEmail: input.skipInviteEmail,
  });
  // Student creation must also verify the app row made by the Auth trigger.
  // Some installations still default new Auth users to the first institution.
  if (input.validateExistingIdentity) {
    await assertAppUserInInstitution(identity.id, input.institutionId);
  }
  if (input.role !== "STUDENT") {
    await alignProvisionedUserDataClass({
      actorUserId: input.actorUserId,
      targetUserId: identity.id,
      targetEmail: identity.email,
      newlyProvisioned: identity.provisioned,
      onlyPromoteNewlyProvisioned: true,
      realReason: "Academics Admin provisioned institutional staff account.",
      testReason: "TEST Academics Admin provisioned test staff account.",
      actorScopeIds: input.actorScopeIds,
    });
  }
  await assignRole(identity.id, input.role, input.actorUserId);
  await grantAcademicsModule(identity.id, input.institutionId, input.actorUserId);
  if (input.role === "STUDENT") {
    await alignStudentDataClassWithTestActor(identity.id, input.actorUserId);
  }
  return identity;
}

/**
 * Explicitly send or resend an activation invitation for an existing Student identity.
 * Reuses the verified student_auth_invite_leases lock, 5-minute cooldown, and activation check.
 * Never creates a duplicate Auth user.
 */
export async function dispatchStudentInvitation(input: {
  authUserId: string;
  email: string;
  fullName: string;
  institutionId: string;
  inviteRedirectModule?: OsModule;
}): Promise<ProvisionedAuthIdentity> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student invitation dispatch requires a configured Supabase service role.",
    );
  }
  return reconcileExistingStudentAuthUser({
    authUserId: input.authUserId,
    email: normalizeEmail(input.email),
    fullName: input.fullName,
    institutionId: input.institutionId,
    inviteRedirectModule: input.inviteRedirectModule ?? "ACADEMICS",
    reuseInvitedWithoutResend: false,
  });
}

export type StudentInvitationStatusCode =
  | "ACTIVATED"
  | "INVITED"
  | "COOLDOWN"
  | "FAILED"
  | "NOT_INVITED";

/**
 * Batch-load invitation status for a page of students using 2 bounded queries
 * (public.users.last_login_at + public.student_auth_invite_leases). Zero N+1 Auth calls.
 */
export async function loadStudentInvitationStatuses(
  institutionId: string,
  students: Array<{ userId: string; officialEmail: string }>,
): Promise<Map<string, StudentInvitationStatusCode>> {
  const result = new Map<string, StudentInvitationStatusCode>();
  if (students.length === 0 || !isServiceRoleConfigured()) {
    return result;
  }
  const userIds = [...new Set(students.map((s) => s.userId).filter(Boolean))];
  const emails = [...new Set(students.map((s) => normalizeEmail(s.officialEmail)).filter(Boolean))];
  const supabase = createServiceRoleClient({ requestTimeoutMs: 6_000 });

  const [usersRes, leasesRes] = await Promise.all([
    userIds.length > 0
      ? supabase
          .from("users")
          .select("id, last_login_at")
          .eq("institution_id", institutionId)
          .in("id", userIds)
      : Promise.resolve({ data: [] as Array<{ id: string; last_login_at: string | null }> }),
    emails.length > 0
      ? supabase
          .from("student_auth_invite_leases")
          .select("normalized_email, status, cooldown_until, updated_at")
          .eq("institution_id", institutionId)
          .in("normalized_email", emails)
      : Promise.resolve({
          data: [] as Array<{
            normalized_email: string;
            status: string;
            cooldown_until: string | null;
            updated_at: string | null;
          }>,
        }),
  ]);

  const activatedUserIds = new Set(
    (usersRes.data ?? [])
      .filter((u) => Boolean(u.last_login_at))
      .map((u) => String(u.id)),
  );
  const leaseByEmail = new Map<
    string,
    { status: string; cooldownUntil: string | null }
  >();
  for (const row of leasesRes.data ?? []) {
    leaseByEmail.set(normalizeEmail(String(row.normalized_email)), {
      status: String(row.status ?? ""),
      cooldownUntil: row.cooldown_until ? String(row.cooldown_until) : null,
    });
  }

  const nowMs = Date.now();
  for (const student of students) {
    if (activatedUserIds.has(student.userId)) {
      result.set(student.userId, "ACTIVATED");
      continue;
    }
    const lease = leaseByEmail.get(normalizeEmail(student.officialEmail));
    if (!lease) {
      result.set(student.userId, "NOT_INVITED");
      continue;
    }
    const statusUpper = lease.status.toUpperCase();
    if (statusUpper === "SENT") {
      const cdMs = lease.cooldownUntil ? Date.parse(lease.cooldownUntil) : NaN;
      result.set(
        student.userId,
        Number.isFinite(cdMs) && cdMs > nowMs ? "COOLDOWN" : "INVITED",
      );
    } else if (statusUpper === "FAILED" || statusUpper === "AMBIGUOUS") {
      result.set(student.userId, "FAILED");
    } else if (statusUpper === "IN_FLIGHT") {
      result.set(student.userId, "COOLDOWN");
    } else {
      result.set(student.userId, "NOT_INVITED");
    }
  }
  return result;
}

/**
 * TEST Academics actors cannot read UNKNOWN-class student profiles (restrictive
 * same-data-class RLS). When a TEST actor provisions/activates a student, align
 * the student to TEST so Enrol & Activate UI and View Student remain usable.
 */
async function alignStudentDataClassWithTestActor(studentUserId: string, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { data: actor, error: actorError } = await supabase
    .from("users")
    .select("data_class")
    .eq("id", actorUserId)
    .maybeSingle();
  if (actorError) {
    logger.error("Actor data_class lookup failed during student align", { code: actorError.code });
    return;
  }
  if (resolveStoredDataClass(actor?.data_class) !== "TEST") return;

  const { data: student, error: studentError } = await supabase
    .from("users")
    .select("data_class")
    .eq("id", studentUserId)
    .maybeSingle();
  if (studentError) {
    logger.error("Student data_class lookup failed during align", { code: studentError.code });
    return;
  }
  if (resolveStoredDataClass(student?.data_class) === "TEST") return;

  const { error } = await supabase.rpc("classify_user_data_class", {
    p_user_id: studentUserId,
    p_data_class: "TEST",
    p_evidence: "ADMIN_VERIFIED",
    p_reason:
      "Academics TEST actor activated student; align data_class for same-class profile RLS.",
  });
  if (error) {
    logger.error("Student data_class align failed", { code: error.code ?? "classify" });
  }
}

async function waitForAppUser(
  userId: string,
  options?: { failureCode?: string; attempts?: number; delayMs?: number },
) {
  const supabase = createServiceRoleClient();
  const attempts = options?.attempts ?? 8;
  const delayMs = options?.delayMs ?? 200;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data } = await supabase.from("users").select("id").eq("id", userId).maybeSingle();
    if (data) return;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new AppError(
    "INTERNAL_ERROR",
    options?.failureCode === "AUTH_USER_SYNC_PENDING"
      ? "AUTH_USER_SYNC_PENDING: Auth user exists but the application user record is not ready yet. Retry shortly."
      : "The application user record was not created.",
    options?.failureCode
      ? { fieldErrors: { failureCode: options.failureCode, resolvedUserId: userId } }
      : undefined,
  );
}

async function findAppUserByEmail(institutionId: string, email: string) {
  const supabase = createServiceRoleClient();
  const normalized = normalizeEmail(email);
  const { data } = await supabase
    .from("users")
    .select("id, email, institution_id")
    .eq("institution_id", institutionId)
    .ilike("email", normalized);
  const match = (data ?? []).find(
    (row) => normalizeEmail(String(row.email ?? "")) === normalized,
  );
  return match
    ? { id: String(match.id), email: String(match.email), institutionId: String(match.institution_id) }
    : null;
}

/** Bounded Auth admin scan for orphan recovery. Prefer public.users when present. */
async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const supabase = createServiceRoleClient();
  const normalized = normalizeEmail(email);
  const maxPages = 5;
  const perPage = 200;
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) {
      logger.error("Auth user lookup failed", { code: error.code ?? "listUsers" });
      return null;
    }
    const users = data?.users ?? [];
    const match = users.find((user) => normalizeEmail(user.email ?? "") === normalized);
    if (match?.id) return match.id;
    if (users.length < perPage) break;
  }
  return null;
}

export async function assignRole(userId: string, role: RoleCode, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("id")
    .eq("code", role)
    .maybeSingle();
  if (roleError || !roleRow) {
    throw new AppError("INTERNAL_ERROR", "Required role is missing.");
  }

  const { error } = await supabase.from("user_roles").upsert(
    {
      user_id: userId,
      role_id: roleRow.id,
      status: "ACTIVE",
      assigned_by: actorUserId,
    },
    { onConflict: "user_id,role_id" },
  );
  if (error) {
    logger.error("Role assignment failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

async function grantAcademicsModule(userId: string, institutionId: string, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: institutionId,
      user_id: userId,
      module: "ACADEMICS",
      status: "ACTIVE",
      granted_by: actorUserId,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Academic module grant failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function syncAppUserStatus(input: {
  userId: string;
  institutionId: string;
  status: "ACTIVE" | "INACTIVE";
  fullName?: string;
  phone?: string | null;
}) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("users")
    .update({
      status: input.status,
      disabled_at: input.status === "ACTIVE" ? null : new Date().toISOString(),
      ...(input.fullName ? { full_name: input.fullName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
    })
    .eq("id", input.userId)
    .eq("institution_id", input.institutionId);
  if (error) {
    logger.error("User status sync failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}
