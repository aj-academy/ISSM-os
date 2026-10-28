/**
 * Fail closed before any identity, seed, or demo-password write.
 * ulfpefapjpglqrqbmgxp is production. No environment flag overrides this.
 * Error text never includes credentials, connection strings, or passwords.
 */

export const PRODUCTION_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
export const QA_PROJECT_REF = "wfjfqrhrvfxhtehipnwv";
export const PASSWORD_ROTATION_CONFIRMATION = "rotate-existing-demo-passwords";

const PRODUCTION_CREDENTIAL_BASENAMES = new Set([
  ".env.local",
  ".env.identities.local",
  ".env.production.local",
]);

export function containsProjectRef(value, projectRef) {
  return String(value ?? "").toLowerCase().includes(projectRef);
}

export function refuseProductionIdentityWrite({ projectRef, targets = [] } = {}) {
  if (containsProjectRef(projectRef, PRODUCTION_PROJECT_REF)) {
    throw new Error(
      "refused: production identity write is blocked for " + PRODUCTION_PROJECT_REF,
    );
  }
  for (const target of targets) {
    if (containsProjectRef(target, PRODUCTION_PROJECT_REF)) {
      throw new Error(
        "refused: production identity write is blocked for " + PRODUCTION_PROJECT_REF,
      );
    }
  }
}

export function assertQaScriptDoesNotReadProductionCredentials(filePaths) {
  for (const filePath of filePaths ?? []) {
    const base = String(filePath).replace(/\\/g, "/").split("/").pop();
    if (PRODUCTION_CREDENTIAL_BASENAMES.has(base)) {
      throw new Error("refused: QA script cannot read production credential file " + base);
    }
  }
}

export function assertNoSilentPasswordReplacement({
  existingPasswordKeys = [],
  rotationConfirmation = "",
} = {}) {
  const occupied = existingPasswordKeys.filter((key) => String(key ?? "").trim() !== "");
  if (occupied.length === 0) return;
  if (rotationConfirmation !== PASSWORD_ROTATION_CONFIRMATION) {
    throw new Error(
      "refused: existing demo passwords would be replaced without CONFIRM_IDENTITY_PASSWORD_ROTATION=" +
        PASSWORD_ROTATION_CONFIRMATION,
    );
  }
}

function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * Production recovery is allowed only when the caller repeats the exact
 * account list and confirms the production project ref. No wildcard, no
 * real-college domain, and no extra account hidden in the allowlist.
 */
export function evaluateProductionAccountRecovery({ confirmation, allowlist, requested }) {
  if (confirmation !== PRODUCTION_PROJECT_REF) {
    throw new Error("refused: production recovery requires exact project confirmation");
  }
  if (!Array.isArray(allowlist) || allowlist.length === 0 || !Array.isArray(requested) || requested.length === 0) {
    throw new Error("refused: production recovery requires an exact account allowlist");
  }
  const allowed = allowlist.map(normalizeEmail);
  const wanted = requested.map(normalizeEmail);
  if (new Set(allowed).size !== allowed.length || new Set(wanted).size !== wanted.length) {
    throw new Error("refused: production recovery account list contains duplicates");
  }
  if (allowed.length !== wanted.length) {
    throw new Error("refused: production recovery account list does not match the allowlist");
  }
  const allowSet = new Set(allowed);
  for (const email of wanted) {
    if (!allowSet.has(email)) {
      throw new Error("refused: production recovery account is not on the allowlist");
    }
    if (!email.endsWith("@issm.test")) {
      throw new Error("refused: production recovery is limited to synthetic @issm.test accounts");
    }
  }
  return wanted;
}
