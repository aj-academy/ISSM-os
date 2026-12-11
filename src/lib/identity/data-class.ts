/**
 * Authoritative identity / record data class for REAL vs TEST isolation.
 *
 * Server-side only classification helpers. Never trust a client-supplied
 * data_class / account_category flag for authorization.
 *
 * Until `users.data_class` is applied and backfilled, email-domain heuristics
 * are used only to *exclude* known synthetic identities from real institutional
 * directories and KPIs — never to grant elevated access.
 */

export const DATA_CLASSES = ["REAL", "TEST", "UNKNOWN"] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

export const VERIFIED_DATA_CLASSES = ["REAL", "TEST"] as const;
export type VerifiedDataClass = (typeof VERIFIED_DATA_CLASSES)[number];

export const ACCOUNT_CLASSIFICATION_EVIDENCE = [
  "PROVISION_MANIFEST",
  "SEED_SCRIPT",
  "INSTITUTIONAL_ROSTER",
  "ADMIN_VERIFIED",
  "USER_PROVISIONING",
] as const;
export type AccountClassificationEvidence = (typeof ACCOUNT_CLASSIFICATION_EVIDENCE)[number];

/** Domains reserved for developer / fixture Auth identities. */
const SYNTHETIC_EMAIL_DOMAINS = ["issm.test", "issm.example", "pending-email.issm.invalid"] as const;

export function normalizeIdentityEmail(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function isSyntheticIdentityEmail(value: string | null | undefined): boolean {
  const email = normalizeIdentityEmail(value);
  if (!email.includes("@")) return false;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (SYNTHETIC_EMAIL_DOMAINS.includes(domain as (typeof SYNTHETIC_EMAIL_DOMAINS)[number])) {
    return true;
  }
  return domain.endsWith(".issm.test") || domain.endsWith(".issm.invalid");
}

/**
 * Authoritative stored classification without email guessing.
 * Unverified or missing values stay UNKNOWN — never auto-promoted to REAL.
 */
export function resolveStoredDataClass(dataClass?: string | null): DataClass {
  const stored = String(dataClass ?? "")
    .trim()
    .toUpperCase();
  if (stored === "REAL" || stored === "TEST" || stored === "UNKNOWN") return stored;
  return "UNKNOWN";
}

export function dataClassBadgeMeta(dataClass: string | null | undefined): {
  value: DataClass;
  label: string;
  tone: "success" | "neutral" | "warning";
} {
  const value = resolveStoredDataClass(dataClass);
  if (value === "REAL") return { value, label: "REAL", tone: "success" };
  if (value === "TEST") return { value, label: "TEST", tone: "neutral" };
  return { value, label: "UNKNOWN", tone: "warning" };
}

export function isAccountClassificationEvidence(
  value: string | null | undefined,
): value is AccountClassificationEvidence {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase();
  return ACCOUNT_CLASSIFICATION_EVIDENCE.includes(normalized as AccountClassificationEvidence);
}

export type AccountClassificationDecision =
  | {
      ok: true;
      dataClass: DataClass;
      evidence: AccountClassificationEvidence | null;
    }
  | {
      ok: false;
      resultingClass: "UNKNOWN";
      reason: string;
    };

/**
 * Validates evidence-based account classification transitions.
 * - Unverified accounts stay UNKNOWN (never auto-promoted to REAL).
 * - Email naming conventions alone cannot classify an account as TEST or REAL.
 * - Synthetic developer email addresses can never be promoted to REAL.
 * - Confirmed REAL and Confirmed TEST require explicit provenance evidence.
 */
export function evaluateAccountClassification(input: {
  proposedClass: string | null | undefined;
  evidence?: string | null;
  email?: string | null;
}): AccountClassificationDecision {
  const proposed = String(input.proposedClass ?? "")
    .trim()
    .toUpperCase();
  if (!proposed || proposed === "UNKNOWN") {
    return { ok: true, dataClass: "UNKNOWN", evidence: null };
  }
  if (proposed !== "REAL" && proposed !== "TEST") {
    return {
      ok: false,
      resultingClass: "UNKNOWN",
      reason: "Invalid account data class.",
    };
  }
  if (proposed === "REAL" && isSyntheticIdentityEmail(input.email)) {
    return {
      ok: false,
      resultingClass: "UNKNOWN",
      reason: "Synthetic developer email addresses cannot be classified as REAL.",
    };
  }
  const evidenceRaw = String(input.evidence ?? "")
    .trim()
    .toUpperCase();
  if (!isAccountClassificationEvidence(evidenceRaw)) {
    return {
      ok: false,
      resultingClass: "UNKNOWN",
      reason: "Confirmed REAL or TEST classification requires verified provenance evidence.",
    };
  }
  if (
    proposed === "REAL" &&
    (evidenceRaw === "PROVISION_MANIFEST" || evidenceRaw === "SEED_SCRIPT")
  ) {
    return {
      ok: false,
      resultingClass: "UNKNOWN",
      reason: "Developer seed or provision manifests cannot classify an account as REAL.",
    };
  }
  if (
    proposed === "TEST" &&
    (evidenceRaw === "INSTITUTIONAL_ROSTER" || evidenceRaw === "USER_PROVISIONING")
  ) {
    return {
      ok: false,
      resultingClass: "UNKNOWN",
      reason: "Institutional roster evidence cannot classify an account as TEST.",
    };
  }
  return {
    ok: true,
    dataClass: proposed,
    evidence: evidenceRaw,
  };
}

/**
 * Mirrors SQL `public.bootstrap_first_real_global_super_admin`.
 * Resolves the initial UNKNOWN bootstrap deadlock for the first legitimate
 * Global Super Admin in an institution without allowing self-elevation or
 * developer TEST super-admin promotion.
 */
export function evaluateFirstRealAdminBootstrap(input: {
  privilegedContext: boolean;
  existingRealGsaCount: number;
  targetStatus: string | null | undefined;
  targetCurrentClass: string | null | undefined;
  targetHasGsaRole: boolean;
  targetEmail: string | null | undefined;
  evidence: string | null | undefined;
  reason: string | null | undefined;
}): { ok: true; dataClass: "REAL"; evidence: "INSTITUTIONAL_ROSTER" | "ADMIN_VERIFIED" } | { ok: false; code: string; reason: string } {
  if (!input.privilegedContext) {
    return {
      ok: false,
      code: "BOOTSTRAP_PRIVILEGED_CONTEXT_REQUIRED",
      reason: "Initial REAL admin bootstrap requires a privileged owner or service_role context.",
    };
  }
  if (input.existingRealGsaCount > 0) {
    return {
      ok: false,
      code: "BOOTSTRAP_ALREADY_COMPLETED",
      reason: "An active REAL Global Super Admin already exists for this institution.",
    };
  }
  if (String(input.targetStatus ?? "").trim().toUpperCase() !== "ACTIVE") {
    return {
      ok: false,
      code: "BOOTSTRAP_TARGET_MUST_BE_ACTIVE",
      reason: "Bootstrap target user must be ACTIVE.",
    };
  }
  const currentClass = resolveStoredDataClass(input.targetCurrentClass);
  if (currentClass !== "UNKNOWN") {
    return {
      ok: false,
      code: "BOOTSTRAP_TARGET_MUST_BE_UNKNOWN",
      reason: "Bootstrap target user must currently have data_class = UNKNOWN.",
    };
  }
  if (!input.targetHasGsaRole) {
    return {
      ok: false,
      code: "BOOTSTRAP_TARGET_MUST_HOLD_GSA_ROLE",
      reason: "Bootstrap target user must hold an active GLOBAL_SUPER_ADMIN or SUPER_ADMIN role.",
    };
  }
  const email = normalizeIdentityEmail(input.targetEmail);
  if (!email || isSyntheticIdentityEmail(email)) {
    return {
      ok: false,
      code: "SYNTHETIC_EMAIL_CANNOT_BE_REAL",
      reason: "Synthetic developer mailboxes cannot be bootstrapped as REAL.",
    };
  }
  const evidence = String(input.evidence ?? "")
    .trim()
    .toUpperCase();
  if (evidence !== "INSTITUTIONAL_ROSTER" && evidence !== "ADMIN_VERIFIED") {
    return {
      ok: false,
      code: "BOOTSTRAP_EVIDENCE_INVALID",
      reason: "Bootstrap requires INSTITUTIONAL_ROSTER or ADMIN_VERIFIED evidence.",
    };
  }
  if (String(input.reason ?? "").trim().length < 10) {
    return {
      ok: false,
      code: "BOOTSTRAP_REASON_REQUIRED",
      reason: "Bootstrap requires a documented audit reason of at least 10 characters.",
    };
  }
  return {
    ok: true,
    dataClass: "REAL",
    evidence,
  };
}

/**
 * Prefer an explicit server-stored class when present (REAL, TEST, or UNKNOWN);
 * when the column is absent/unset, fall back to synthetic-email detection for
 * exclusion-only pre-migration paths.
 */
export function resolveDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): DataClass {
  const stored = String(input.dataClass ?? "")
    .trim()
    .toUpperCase();
  if (stored === "TEST" || stored === "REAL" || stored === "UNKNOWN") return stored;
  return isSyntheticIdentityEmail(input.email) ? "TEST" : "REAL";
}

export function isTestDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): boolean {
  return resolveDataClass(input) === "TEST";
}

export function isRealDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): boolean {
  return resolveDataClass(input) === "REAL";
}

export function isUnknownDataClass(input: {
  dataClass?: string | null;
}): boolean {
  return resolveStoredDataClass(input.dataClass) === "UNKNOWN";
}

/**
 * Strict same-class check for verified operations (login-link release, cross-class assertions).
 * UNKNOWN is never treated as verified REAL or verified TEST.
 */
export function sameDataClass(actor: DataClass, record: DataClass): boolean {
  if (actor === "UNKNOWN" || record === "UNKNOWN") return false;
  return actor === record;
}

/**
 * Mirrors SQL `public.identity_data_class_visible`.
 * Confirmed TEST sessions read only TEST identities (and self).
 * Non-TEST (REAL and unclassified UNKNOWN) sessions read non-TEST identities and never read TEST.
 */
export function isIdentityVisibleToActor(
  actor: DataClass,
  record: DataClass,
  isSelf = false,
): boolean {
  if (isSelf) return true;
  if (actor === "TEST") return record === "TEST";
  return record !== "TEST";
}

/**
 * Mirrors SQL `public.user_id_data_class_visible(target_user_id uuid)`.
 * Evaluates only the target user's stored data_class via SECURITY DEFINER without
 * being blocked by the caller's `public.users` SELECT RLS policies.
 * Returns false when the caller is unauthenticated or the target user is null/missing.
 */
export function isUserIdDataClassVisibleToActor(input: {
  actorAuthenticated: boolean;
  actorDataClass?: DataClass | null;
  targetUserId?: string | null;
  targetUserExists: boolean;
  targetDataClass?: DataClass | null;
}): boolean {
  if (!input.actorAuthenticated) return false;
  if (!input.targetUserId || !input.targetUserExists) return false;
  const actorClass = resolveStoredDataClass(input.actorDataClass);
  const targetClass = resolveStoredDataClass(input.targetDataClass);
  return isIdentityVisibleToActor(actorClass, targetClass, false);
}

/**
 * Combined PostgreSQL RLS evaluation for `public.student_profiles` and
 * `public.faculty_profiles`:
 *   effective_access = (at least one PERMISSIVE policy matches)
 *                      AND (all RESTRICTIVE policies match)
 * The restrictive `*_restrict_same_data_class` policy uses
 * `user_id = auth.uid() OR public.user_id_data_class_visible(user_id)` so it
 * never strips access granted by permissive policies due to `public.users` RLS,
 * and never grants access when permissive policies deny the row.
 */
export function evaluateIdentityProfileRlsVisibility(input: {
  actorUserId?: string | null;
  actorInstitutionId: string;
  actorCampusId?: string | null;
  actorDataClass?: DataClass | null;
  actorRole:
    | "GLOBAL_SUPER_ADMIN"
    | "ACADEMIC_ADMIN"
    | "FACULTY_COORDINATOR"
    | "CLASS_TEACHER"
    | "FACULTY"
    | "STUDENT"
    | "UNPRIVILEGED";
  profileUserId?: string | null;
  profileOwnerExists?: boolean;
  profileOwnerDataClass?: DataClass | null;
  profileInstitutionId: string;
  profileCampusId?: string | null;
  /** Whether faculty/coordinator/class-teacher has academic scope/assignment for this student. */
  hasAcademicMapping?: boolean;
}): {
  permissiveAllowed: boolean;
  restrictiveAllowed: boolean;
  visible: boolean;
} {
  if (!input.actorUserId) {
    return { permissiveAllowed: false, restrictiveAllowed: false, visible: false };
  }

  const isSelf = Boolean(input.profileUserId && input.profileUserId === input.actorUserId);
  const sameInstitution = input.actorInstitutionId === input.profileInstitutionId;
  const sameCampus =
    input.actorRole === "GLOBAL_SUPER_ADMIN" ||
    (input.profileCampusId != null &&
      input.actorCampusId != null &&
      input.profileCampusId === input.actorCampusId) ||
    (input.profileCampusId == null && input.actorCampusId == null);

  let permissiveAllowed = false;
  if (isSelf) {
    permissiveAllowed = true;
  } else if (sameInstitution) {
    switch (input.actorRole) {
      case "GLOBAL_SUPER_ADMIN":
        permissiveAllowed = true;
        break;
      case "ACADEMIC_ADMIN":
        permissiveAllowed = sameCampus;
        break;
      case "FACULTY_COORDINATOR":
      case "FACULTY":
        permissiveAllowed = sameCampus && Boolean(input.hasAcademicMapping);
        break;
      case "CLASS_TEACHER":
        // Class teacher policy checks active enrolment + class teacher assignment in same institution.
        permissiveAllowed = Boolean(input.hasAcademicMapping);
        break;
      default:
        permissiveAllowed = false;
        break;
    }
  }

  const restrictiveAllowed =
    isSelf ||
    isUserIdDataClassVisibleToActor({
      actorAuthenticated: true,
      actorDataClass: input.actorDataClass,
      targetUserId: input.profileUserId,
      targetUserExists: input.profileOwnerExists ?? Boolean(input.profileUserId),
      targetDataClass: input.profileOwnerDataClass,
    });

  return {
    permissiveAllowed,
    restrictiveAllowed,
    visible: permissiveAllowed && restrictiveAllowed,
  };
}

/**
 * Apply a PostgREST exclusion for known @issm.test fixture mailboxes.
 * Exclusion-only — never used to grant elevated access.
 */
export function applyExcludeSyntheticEmails<
  T extends { not: (column: string, operator: string, value: string) => T },
>(query: T, column = "email"): T {
  return query
    .not(column, "ilike", "%@issm.test")
    .not(column, "ilike", "%.issm.test")
    .not(column, "ilike", "%@issm.example")
    .not(column, "ilike", "%@pending-email.issm.invalid");
}

/**
 * Institutional counts and directory filtering.
 * - Before `users.data_class` exists (`storedDataClass: false`), known synthetic emails are excluded.
 * - When the column exists but verified REAL accounts have not been backfilled yet
 *   (`storedDataClass: false, columnPresent: true`), confirmed TEST rows and synthetic emails
 *   are excluded while UNKNOWN institutional accounts remain visible.
 * - Once verified REAL accounts exist (`storedDataClass: true`), stored `data_class = 'REAL'` is required.
 */
export function applyInstitutionalUserScope<T>(
  query: T,
  options: {
    storedDataClass: boolean;
    columnPresent?: boolean;
    actorDataClass?: DataClass | null;
  },
  column = "email",
): T {
  if (options.columnPresent && options.actorDataClass === "TEST") {
    return (query as unknown as { eq: (column: string, value: string) => T }).eq(
      "data_class",
      "TEST",
    );
  }
  if (options.storedDataClass) {
    return (query as unknown as { eq: (column: string, value: string) => T }).eq(
      "data_class",
      "REAL",
    );
  }
  let next = applyExcludeSyntheticEmails(
    query as Parameters<typeof applyExcludeSyntheticEmails>[0],
    column,
  ) as unknown as T;
  if (options.columnPresent) {
    const withNeq = next as unknown as {
      neq?: (col: string, val: string) => T;
      not?: (col: string, op: string, val: string) => T;
    };
    if (typeof withNeq.neq === "function") {
      next = withNeq.neq("data_class", "TEST");
    } else if (typeof withNeq.not === "function") {
      next = withNeq.not("data_class", "eq", "TEST");
    }
  }
  return next;
}

export function dataClassColumnMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return error.code === "42703" || error.code === "PGRST204" || message.includes("data_class");
}

export type InvitedUserClassificationPlan =
  | { kind: "noop" }
  | {
      kind: "classify";
      dataClass: "REAL" | "TEST";
      evidence: "USER_PROVISIONING" | "ADMIN_VERIFIED";
      reason: string;
    }
  | {
      kind: "reject";
      code: "FORBIDDEN" | "VALIDATION_ERROR";
      message: string;
    };

/**
 * Shared REAL / TEST / UNKNOWN classification planner for authorized user provisioning
 * (Global Super Admin and Academics Admin).
 *
 * - REAL actor: classifies eligible UNKNOWN users as REAL (`USER_PROVISIONING`),
 *   refuses synthetic mailboxes, refuses linking TEST accounts, and optionally
 *   refuses auto-promoting pre-existing unrelated UNKNOWN identities when
 *   `onlyPromoteNewlyProvisioned` is true.
 * - TEST actor: classifies eligible UNKNOWN users as TEST (`ADMIN_VERIFIED`),
 *   refuses touching REAL accounts.
 * - UNKNOWN actor: never auto-promotes to REAL/TEST, still refuses TEST targets.
 */
export function planInvitedUserDataClassAlignment(input: {
  actorDataClass: DataClass;
  targetDataClass: DataClass;
  targetEmail: string;
  onlyPromoteNewlyProvisioned?: boolean;
  newlyProvisioned?: boolean;
  realReason?: string;
  testReason?: string;
}): InvitedUserClassificationPlan {
  if (input.actorDataClass === "REAL") {
    if (input.targetDataClass === "TEST") {
      return {
        kind: "reject",
        code: "FORBIDDEN",
        message:
          "This email belongs to a test account and cannot be invited from a real institutional session.",
      };
    }
    if (input.targetDataClass === "REAL") {
      return { kind: "noop" };
    }
    if (isSyntheticIdentityEmail(input.targetEmail)) {
      return {
        kind: "reject",
        code: "VALIDATION_ERROR",
        message:
          "Synthetic test email addresses cannot be provisioned as real institutional users.",
      };
    }
    if (input.onlyPromoteNewlyProvisioned && !input.newlyProvisioned) {
      return { kind: "noop" };
    }
    return {
      kind: "classify",
      dataClass: "REAL",
      evidence: "USER_PROVISIONING",
      reason:
        input.realReason ?? "Global Super Admin provisioned institutional platform user.",
    };
  }

  if (input.actorDataClass === "TEST") {
    if (input.targetDataClass === "REAL") {
      return {
        kind: "reject",
        code: "FORBIDDEN",
        message:
          "This email belongs to a real institutional account and cannot be modified from a test session.",
      };
    }
    if (input.targetDataClass === "TEST") {
      return { kind: "noop" };
    }
    if (input.onlyPromoteNewlyProvisioned && !input.newlyProvisioned) {
      return {
        kind: "reject",
        code: "FORBIDDEN",
        message:
          "This email belongs to a protected account outside your data scope and cannot be invited here.",
      };
    }
    return {
      kind: "classify",
      dataClass: "TEST",
      evidence: "ADMIN_VERIFIED",
      reason: input.testReason ?? "TEST Global Super Admin provisioned test platform user.",
    };
  }

  if (input.targetDataClass === "TEST") {
    return {
      kind: "reject",
      code: "FORBIDDEN",
      message: "This email belongs to a test account and cannot be invited here.",
    };
  }
  return { kind: "noop" };
}
