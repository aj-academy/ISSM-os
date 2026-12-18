export const ACADEMICS_INVITATION_LIFECYCLE_STATUSES = [
  "INVITATION_ACCEPTED",
  "INVITATION_PENDING",
  "INVITATION_EXPIRED",
  "INVITATION_FAILED",
  "INVITATION_REVOKED",
  "EXISTING_ACCOUNT_GRANTED",
  "STATUS_UNAVAILABLE",
] as const;

export type AcademicsInvitationLifecycleStatus =
  (typeof ACADEMICS_INVITATION_LIFECYCLE_STATUSES)[number];

export const ACADEMICS_INVITATION_LIFECYCLE_LABELS: Record<
  AcademicsInvitationLifecycleStatus,
  string
> = {
  INVITATION_ACCEPTED: "Invitation accepted",
  INVITATION_PENDING: "Invitation pending",
  INVITATION_EXPIRED: "Invitation expired",
  INVITATION_FAILED: "Invitation failed",
  INVITATION_REVOKED: "Invitation revoked",
  EXISTING_ACCOUNT_GRANTED: "Existing account access granted",
  STATUS_UNAVAILABLE: "Invitation status unavailable",
};

export const ACADEMICS_ACCOUNT_STATUS_LABELS: Record<
  "ACTIVE" | "INACTIVE" | "SUSPENDED",
  string
> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  SUSPENDED: "Suspended",
};

export const PLATFORM_INVITATION_AUDIT_ACTIONS = [
  "PLATFORM_USER_INVITED",
  "PLATFORM_USER_INVITATION_RESENT",
  "ACADEMICS_STAFF_INVITATION_CREATED",
  "ACADEMICS_STAFF_INVITATION_RESENT",
  "ADMISSIONS_STAFF_INVITED",
  "VENDOR_USER_INVITED",
] as const;

export const PLATFORM_INVITATION_STATUSES = [
  "INVITATION_ACCEPTED",
  "INVITATION_PENDING",
  "INVITATION_NOT_SENT",
  "INVITATION_FAILED",
  "STATUS_UNAVAILABLE",
] as const;

export type PlatformInvitationStatus = (typeof PLATFORM_INVITATION_STATUSES)[number];

export const PLATFORM_INVITATION_STATUS_LABELS: Record<PlatformInvitationStatus, string> = {
  INVITATION_ACCEPTED: "Invitation accepted",
  INVITATION_PENDING: "Invitation sent — pending acceptance",
  INVITATION_NOT_SENT: "Invitation not sent",
  INVITATION_FAILED: "Invitation failed",
  STATUS_UNAVAILABLE: "Invitation status unavailable",
};

/** Supabase Auth invite / recovery tokens expire after 24 hours by default. */
export const DEFAULT_INVITE_EXPIRY_MS = 24 * 60 * 60 * 1000;
export const STAFF_INVITE_RESEND_COOLDOWN_MS = 5 * 60 * 1000;

export type StaffInviteAuditSnapshot = {
  action: string;
  delivery?: string | null;
  failed?: boolean;
  createdAt: string;
};

export type DeriveAcademicsInvitationInput = {
  accountStatus: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  authLookupOk: boolean;
  invitedAt?: string | null;
  emailConfirmedAt?: string | null;
  lastSignInAt?: string | null;
  latestInviteAudit?: StaffInviteAuditSnapshot | null;
  nowMs?: number;
  inviteExpiryMs?: number;
};

export type DerivedAcademicsInvitationState = {
  lifecycleStatus: AcademicsInvitationLifecycleStatus;
  lifecycleLabel: string;
  accountStatusLabel: string;
  invitedAt: string | null;
  acceptedAt: string | null;
  canResendInvitation: boolean;
};

function parseIsoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function newestTimestamp(
  ...candidates: Array<{ iso: string | null | undefined; ms: number | null }>
): { iso: string | null; ms: number | null } {
  let bestIso: string | null = null;
  let bestMs: number | null = null;
  for (const item of candidates) {
    if (item.ms == null || !item.iso) continue;
    if (bestMs == null || item.ms > bestMs) {
      bestMs = item.ms;
      bestIso = item.iso;
    }
  }
  return { iso: bestIso, ms: bestMs };
}

/**
 * Derives reliable staff invitation lifecycle state from account status,
 * Supabase Auth timestamps, and invitation audit logs.
 *
 * Never treats an active profile alone as accepted, and never treats a
 * historical sign-in before the latest invite dispatch as acceptance.
 */
export function deriveAcademicsInvitationStatus(
  input: DeriveAcademicsInvitationInput,
): DerivedAcademicsInvitationState {
  const nowMs = input.nowMs ?? Date.now();
  const inviteExpiryMs = input.inviteExpiryMs ?? DEFAULT_INVITE_EXPIRY_MS;
  const accountStatusLabel = ACADEMICS_ACCOUNT_STATUS_LABELS[input.accountStatus] ?? "Active";
  const audit = input.latestInviteAudit ?? null;
  const auditDelivery = String(audit?.delivery ?? "").trim().toUpperCase();
  const auditFailed = Boolean(audit?.failed) || auditDelivery === "FAILED" || auditDelivery === "INVITE_FAILED";

  const authInvitedMs = parseIsoMs(input.invitedAt);
  const auditInvitedIso =
    audit &&
    (audit.action === "ACADEMICS_STAFF_INVITATION_CREATED" ||
      audit.action === "ACADEMICS_STAFF_INVITATION_RESENT") &&
    auditDelivery !== "REUSED" &&
    !auditFailed
      ? audit.createdAt
      : null;
  const auditInvitedMs = parseIsoMs(auditInvitedIso);
  const latestInvite = newestTimestamp(
    { iso: input.invitedAt ?? null, ms: authInvitedMs },
    { iso: auditInvitedIso, ms: auditInvitedMs },
  );

  const lastSignInMs = parseIsoMs(input.lastSignInAt);
  const emailConfirmedMs = parseIsoMs(input.emailConfirmedAt);

  let lifecycleStatus: AcademicsInvitationLifecycleStatus;
  let acceptedAt: string | null = null;

  if (input.accountStatus !== "ACTIVE") {
    lifecycleStatus = "INVITATION_REVOKED";
  } else if (auditFailed) {
    lifecycleStatus = "INVITATION_FAILED";
  } else if (!input.authLookupOk) {
    lifecycleStatus =
      auditDelivery === "REUSED" ? "EXISTING_ACCOUNT_GRANTED" : "STATUS_UNAVAILABLE";
  } else if (auditDelivery === "REUSED") {
    if (lastSignInMs != null) {
      lifecycleStatus = "EXISTING_ACCOUNT_GRANTED";
      acceptedAt = input.lastSignInAt ?? null;
    } else if (latestInvite.ms != null) {
      lifecycleStatus =
        nowMs - latestInvite.ms > inviteExpiryMs ? "INVITATION_EXPIRED" : "INVITATION_PENDING";
    } else {
      lifecycleStatus = "STATUS_UNAVAILABLE";
    }
  } else if (latestInvite.ms != null) {
    if (lastSignInMs != null && lastSignInMs >= latestInvite.ms) {
      lifecycleStatus = "INVITATION_ACCEPTED";
      acceptedAt = input.lastSignInAt ?? null;
    } else if (nowMs - latestInvite.ms > inviteExpiryMs) {
      lifecycleStatus = "INVITATION_EXPIRED";
    } else {
      lifecycleStatus = "INVITATION_PENDING";
    }
  } else if (lastSignInMs != null && emailConfirmedMs != null) {
    lifecycleStatus = "EXISTING_ACCOUNT_GRANTED";
    acceptedAt = input.lastSignInAt ?? null;
  } else {
    lifecycleStatus = "STATUS_UNAVAILABLE";
  }

  const canResendInvitation =
    input.accountStatus === "ACTIVE" &&
    (lifecycleStatus === "INVITATION_PENDING" ||
      lifecycleStatus === "INVITATION_EXPIRED" ||
      lifecycleStatus === "INVITATION_FAILED");

  return {
    lifecycleStatus,
    lifecycleLabel: ACADEMICS_INVITATION_LIFECYCLE_LABELS[lifecycleStatus],
    accountStatusLabel,
    invitedAt: latestInvite.iso,
    acceptedAt,
    canResendInvitation,
  };
}

export type DerivePlatformInvitationInput = {
  authLookupOk: boolean;
  invitedAt?: string | null;
  emailConfirmedAt?: string | null;
  lastSignInAt?: string | null;
  latestInviteAudit?: StaffInviteAuditSnapshot | null;
};

export type DerivedPlatformInvitationState = {
  status: PlatformInvitationStatus;
  label: string;
  invitedAt: string | null;
  acceptedAt: string | null;
};

/**
 * Derives invitation status for the Global Super Admin Users directory
 * independently from `public.users.status` (Active / Inactive / Suspended).
 *
 * Uses authoritative Supabase Auth timestamps (`invited_at`, `email_confirmed_at`,
 * `last_sign_in_at`) together with platform/module invitation audit records.
 * Never treats an active account alone or a pre-invite sign-in as acceptance,
 * never displays a failed attempt as sent, and reports unavailable when
 * historical invitation evidence is absent or Auth metadata cannot be read.
 */
export function derivePlatformUserInvitationStatus(
  input: DerivePlatformInvitationInput,
): DerivedPlatformInvitationState {
  const audit = input.latestInviteAudit ?? null;
  const auditDelivery = String(audit?.delivery ?? "").trim().toUpperCase();
  const auditFailed =
    Boolean(audit?.failed) ||
    auditDelivery === "FAILED" ||
    auditDelivery === "INVITE_FAILED";
  const auditNoEmailFallback = auditDelivery === "INVITE_FALLBACK_NO_EMAIL";
  const auditCreatedMs = parseIsoMs(audit?.createdAt);
  const authInvitedMs = parseIsoMs(input.invitedAt);

  const isSupportedInviteAction = Boolean(
    audit &&
      (PLATFORM_INVITATION_AUDIT_ACTIONS as readonly string[]).includes(audit.action),
  );
  const auditInvitedIso =
    isSupportedInviteAction &&
    auditDelivery !== "REUSED" &&
    !auditFailed &&
    !auditNoEmailFallback
      ? audit!.createdAt
      : null;
  const auditInvitedMs = parseIsoMs(auditInvitedIso);
  const latestInvite = newestTimestamp(
    { iso: input.invitedAt ?? null, ms: authInvitedMs },
    { iso: auditInvitedIso, ms: auditInvitedMs },
  );

  const lastSignInMs = parseIsoMs(input.lastSignInAt);
  const emailConfirmedMs = parseIsoMs(input.emailConfirmedAt);

  let status: PlatformInvitationStatus;
  let acceptedAt: string | null = null;

  if (
    auditFailed &&
    (authInvitedMs == null || (auditCreatedMs != null && auditCreatedMs >= authInvitedMs))
  ) {
    status = "INVITATION_FAILED";
  } else if (!input.authLookupOk) {
    status = "STATUS_UNAVAILABLE";
  } else if (latestInvite.ms != null) {
    if (
      emailConfirmedMs != null &&
      lastSignInMs != null &&
      lastSignInMs >= latestInvite.ms
    ) {
      status = "INVITATION_ACCEPTED";
      acceptedAt = input.lastSignInAt ?? null;
    } else {
      status = "INVITATION_PENDING";
    }
  } else if (auditNoEmailFallback) {
    status = "INVITATION_NOT_SENT";
  } else if (lastSignInMs == null && emailConfirmedMs == null) {
    status = "INVITATION_NOT_SENT";
  } else {
    status = "STATUS_UNAVAILABLE";
  }

  return {
    status,
    label: PLATFORM_INVITATION_STATUS_LABELS[status],
    invitedAt: latestInvite.iso,
    acceptedAt,
  };
}
