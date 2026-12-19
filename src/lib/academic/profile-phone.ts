/**
 * Academics profile phone helpers.
 * Prefer Indian 10-digit mobiles; preserve existing valid international E.164 values.
 * Never truncates stored values — only normalizes accepted inputs for write.
 */

const INDIAN_MOBILE_10 = /^[6-9]\d{9}$/;

export type ProfilePhoneValidation =
  | { ok: true; value: string | null; displayDigits: string | null }
  | { ok: false; message: string };

function stripToDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

function isIndianMobile10(digits: string): boolean {
  return INDIAN_MOBILE_10.test(digits);
}

/**
 * Validate and optionally normalize a profile phone for write.
 * Empty → null. Bare 10-digit Indian → +91XXXXXXXXXX. Existing +91 / valid E.164 kept.
 * Rejects letters and Indian numbers that are not exactly 10 digits (after stripping +91/0).
 */
export function validateProfilePhoneInput(
  raw: string | null | undefined,
  opts?: { required?: boolean; fieldLabel?: string },
): ProfilePhoneValidation {
  const label = opts?.fieldLabel ?? "Mobile number";
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    if (opts?.required) {
      return { ok: false, message: `${label} is required (10-digit Indian mobile).` };
    }
    return { ok: true, value: null, displayDigits: null };
  }
  if (/[A-Za-z]/.test(trimmed)) {
    return { ok: false, message: `${label} must contain digits only.` };
  }

  const hasPlus = trimmed.startsWith("+");
  let digits = stripToDigits(trimmed);
  if (!digits) {
    return { ok: false, message: `${label} must contain digits only.` };
  }
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.length === 11 && digits.startsWith("0") && isIndianMobile10(digits.slice(1))) {
    digits = `91${digits.slice(1)}`;
  }
  if (digits.length === 10 && isIndianMobile10(digits)) {
    return {
      ok: true,
      value: `+91${digits}`,
      displayDigits: digits,
    };
  }
  if (digits.length === 12 && digits.startsWith("91") && isIndianMobile10(digits.slice(2))) {
    return {
      ok: true,
      value: `+${digits}`,
      displayDigits: digits.slice(2),
    };
  }

  // Preserve legitimate international contacts (non-IN) already stored or entered with +.
  if (hasPlus && digits.length >= 8 && digits.length <= 15 && !digits.startsWith("91")) {
    return {
      ok: true,
      value: `+${digits}`,
      displayDigits: digits,
    };
  }

  return {
    ok: false,
    message: `${label} must be a valid 10-digit Indian mobile number.`,
  };
}

/** Client input filter: keep at most 10 digit characters for Indian entry UIs. */
export function clampIndianMobileDigits(raw: string): string {
  const digits = stripToDigits(raw);
  if (digits.startsWith("91") && digits.length > 10) {
    return digits.slice(-10).slice(0, 10);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1, 11);
  }
  return digits.slice(0, 10);
}
