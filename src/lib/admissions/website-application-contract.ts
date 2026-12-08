/**
 * Website → Admissions Application intake field defaults (pure).
 * Application.php aliases are accepted; university preference codes are not invented.
 */

export const DEFAULT_WEBSITE_APPLICATION_MAPPINGS: ReadonlyArray<{
  external_field: string;
  issm_field: string;
}> = [
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "offering_code", issm_field: "offering_code" },
  { external_field: "programme_code", issm_field: "programme_code" },
  // Observed Application.php / applicationprocess.php field names (issm.in).
  { external_field: "firstname", issm_field: "first_name" },
  { external_field: "admlstname", issm_field: "last_name" },
  { external_field: "Admemail", issm_field: "email" },
  { external_field: "admMblNumber", issm_field: "mobile" },
];

/**
 * Admin mappings win. Built-in defaults still apply for ISSM fields the admin has not
 * mapped and external fields the admin has not configured.
 */
export function mergeWithDefaultApplicationMappings(
  configured: Array<{ external_field: string; issm_field: string }>,
): Array<{ external_field: string; issm_field: string }> {
  if (configured.length === 0) return [...DEFAULT_WEBSITE_APPLICATION_MAPPINGS];
  const mappedIssm = new Set(
    configured.filter((m) => m.issm_field !== "ignore").map((m) => m.issm_field),
  );
  const mappedExternal = new Set(configured.map((m) => m.external_field));
  return [
    ...configured,
    ...DEFAULT_WEBSITE_APPLICATION_MAPPINGS.filter(
      (m) => !mappedIssm.has(m.issm_field) && !mappedExternal.has(m.external_field),
    ),
  ];
}

export const VERIFIED_PAYMENT_STATUSES = [
  "CAPTURED",
  "PAID",
  "VERIFIED",
  "SUCCESS",
] as const;

export type WebsiteApplicationPaymentEvaluation = {
  allowed: boolean;
  verified: boolean;
  status: "PAID" | "UNVERIFIED" | "FAILED";
  reason: string | null;
  gateway: string | null;
  gatewayStatusCode: string | null;
  amountPaid: string | null;
  currency: string;
  paymentReference: string | null;
  bankRefNo: string | null;
  applicationRef: string | null;
};

/**
 * Evaluates payment gateway fields on an incoming website application payload.
 * - Any failed, pending, unpaid, or non-RC111 gateway callback is rejected (PAYMENT_NOT_VERIFIED).
 * - Unpaid or unverified submissions are never marked PAID.
 * - Verified gateway callbacks (e.g. Camspay RC111 / status=captured) produce a verified PAID record.
 */
export function evaluateWebsiteApplicationPayment(
  payload: Record<string, unknown>,
  options?: { requireVerifiedPayment?: boolean },
): WebsiteApplicationPaymentEvaluation {
  const rawStatus = String(payload.payment_status ?? "").trim();
  const statusUpper = rawStatus.toUpperCase();
  const rawCamspayCode = String(payload.camspay_status_code ?? payload.resc ?? "").trim();
  const camspayCodeUpper = rawCamspayCode.toUpperCase();
  const rawVerified = payload.payment_verified;
  const rawAmount = String(payload.amount_paid ?? payload.amount ?? "").trim();
  const currency = String(payload.currency ?? "INR").trim() || "INR";

  const paymentRef =
    String(
      payload.camspay_ref ??
        payload.camspayrefno ??
        payload.payment_reference ??
        payload.bank_ref_no ??
        payload.banktrxnrefno ??
        "",
    ).trim() || null;
  const bankRefNo =
    String(payload.bank_ref_no ?? payload.banktrxnrefno ?? "").trim() || null;
  const applicationRef =
    String(
      payload.application_ref ??
        payload.trxnid ??
        payload.external_submission_id ??
        payload.request_id ??
        "",
    ).trim() || null;

  const fail = (reason: string): WebsiteApplicationPaymentEvaluation => ({
    allowed: false,
    verified: false,
    status: "FAILED",
    reason,
    gateway: camspayCodeUpper ? "CAMSPAY" : rawStatus ? "WEBSITE_GATEWAY" : null,
    gatewayStatusCode: camspayCodeUpper || null,
    amountPaid: rawAmount || null,
    currency,
    paymentReference: paymentRef,
    bankRefNo,
    applicationRef,
  });

  if (
    rawVerified === false ||
    rawVerified === "false" ||
    rawVerified === 0 ||
    rawVerified === "0"
  ) {
    return fail("PAYMENT_NOT_VERIFIED");
  }

  if (camspayCodeUpper !== "" && camspayCodeUpper !== "RC111") {
    return fail("PAYMENT_NOT_VERIFIED");
  }

  if (
    statusUpper !== "" &&
    !(VERIFIED_PAYMENT_STATUSES as readonly string[]).includes(statusUpper)
  ) {
    return fail("PAYMENT_NOT_VERIFIED");
  }

  const hasVerifiedGatewayCode = camspayCodeUpper === "RC111";
  const hasVerifiedStatus = (VERIFIED_PAYMENT_STATUSES as readonly string[]).includes(
    statusUpper,
  );
  const isVerified = hasVerifiedGatewayCode || hasVerifiedStatus;

  if (isVerified) {
    if (rawAmount !== "") {
      const numericAmount = Number(rawAmount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return fail("INVALID_PAYMENT_AMOUNT");
      }
    }
    return {
      allowed: true,
      verified: true,
      status: "PAID",
      reason: null,
      gateway: camspayCodeUpper ? "CAMSPAY" : "WEBSITE_GATEWAY",
      gatewayStatusCode: camspayCodeUpper || null,
      amountPaid: rawAmount || null,
      currency,
      paymentReference: paymentRef ?? applicationRef,
      bankRefNo,
      applicationRef,
    };
  }

  if (
    options?.requireVerifiedPayment ||
    rawVerified === true ||
    rawVerified === "true"
  ) {
    return fail("PAYMENT_NOT_VERIFIED");
  }

  return {
    allowed: true,
    verified: false,
    status: "UNVERIFIED",
    reason: null,
    gateway: null,
    gatewayStatusCode: null,
    amountPaid: null,
    currency,
    paymentReference: null,
    bankRefNo: null,
    applicationRef,
  };
}

export type AwardingUniversityOption = {
  id: string;
  code: string;
  name: string;
};

export type AwardingUniversityMatchResult =
  | { ok: true; awardingUniversityId: string | null }
  | { ok: false; result: "FAILED_MAPPING" | "AMBIGUOUS"; reason: string };

function normalizeUniversityToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Extracts optional awarding university preference from website application payloads
 * (Application.php / camsuccess.php `preferred_university` or `location2`).
 * Blank or literal `"null"` returns `null` (valid optional selection).
 */
export function extractWebsiteAwardingUniversityPreference(
  payload: Record<string, unknown>,
): string | null {
  const candidates = [
    payload.preferred_university,
    payload.awarding_university_code,
    payload.awarding_university,
    payload.location2,
  ];
  for (const raw of candidates) {
    if (raw === null || raw === undefined) continue;
    const trimmed = String(raw).trim();
    if (!trimmed || trimmed.toLowerCase() === "null") continue;
    return trimmed;
  }
  return null;
}

/**
 * Resolves an optional website university preference (e.g. "Alagappa", "Malaysia")
 * against the offering's active linked awarding universities.
 * - Blank preference → `{ ok: true, awardingUniversityId: null }` (never auto-assigned).
 * - Unknown non-blank preference → fails closed (`FAILED_MAPPING`, `UNKNOWN_AWARDING_UNIVERSITY`).
 */
export function resolveWebsiteAwardingUniversityOption(
  preference: string | null | undefined,
  options: ReadonlyArray<AwardingUniversityOption>,
): AwardingUniversityMatchResult {
  const raw = String(preference ?? "").trim();
  if (!raw || raw.toLowerCase() === "null") {
    return { ok: true, awardingUniversityId: null };
  }
  const needle = normalizeUniversityToken(raw);
  if (!needle) {
    return { ok: true, awardingUniversityId: null };
  }

  const byCode = options.filter((o) => normalizeUniversityToken(o.code) === needle);
  if (byCode.length === 1) {
    return { ok: true, awardingUniversityId: byCode[0].id };
  }
  if (byCode.length > 1) {
    return { ok: false, result: "AMBIGUOUS", reason: "AMBIGUOUS_AWARDING_UNIVERSITY" };
  }

  const byName = options.filter((o) => normalizeUniversityToken(o.name) === needle);
  if (byName.length === 1) {
    return { ok: true, awardingUniversityId: byName[0].id };
  }
  if (byName.length > 1) {
    return { ok: false, result: "AMBIGUOUS", reason: "AMBIGUOUS_AWARDING_UNIVERSITY" };
  }

  const byContains = options.filter((o) => {
    const codeNorm = normalizeUniversityToken(o.code);
    const nameNorm = normalizeUniversityToken(o.name);
    return (
      (codeNorm.length > 0 && (codeNorm.includes(needle) || needle.includes(codeNorm))) ||
      (nameNorm.length > 0 && nameNorm.includes(needle))
    );
  });
  if (byContains.length === 1) {
    return { ok: true, awardingUniversityId: byContains[0].id };
  }
  if (byContains.length > 1) {
    return { ok: false, result: "AMBIGUOUS", reason: "AMBIGUOUS_AWARDING_UNIVERSITY" };
  }

  return { ok: false, result: "FAILED_MAPPING", reason: "UNKNOWN_AWARDING_UNIVERSITY" };
}

export function formatApplicationFeeAmount(
  amountPaid: string | null | undefined,
  currency = "INR",
): string | null {
  const raw = String(amountPaid ?? "").trim();
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return raw;
  const isWhole = Math.abs(num - Math.round(num)) < 1e-9;
  const formatted = num.toLocaleString("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency.toUpperCase() === "INR" ? `₹${formatted}` : `${currency.toUpperCase()} ${formatted}`;
}
