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
