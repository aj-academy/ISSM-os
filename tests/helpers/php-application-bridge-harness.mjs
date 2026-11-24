/**
 * Local JS harness mirroring integrations/php-issm-application-bridge behaviour
 * for mocked contract tests (PHP CLI is not required on the agent host).
 */

export function normalizeMobile(value) {
  let digits = String(value ?? "").replace(/\D+/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

/**
 * @param {Record<string, unknown>} post
 * @param {string} [externalSubmissionId]
 * @param {Record<string, any>} [config]
 * @returns {{ error?: string, payload?: Record<string, string> }}
 */
export function mapPayload(post, externalSubmissionId = "", config = {}) {
  let university = String(post.location2 ?? "").trim();
  if (university === "null") university = "";

  const programmeMap = config.university_to_programme_code ?? {};
  const offeringMap = config.university_to_offering_code ?? {};

  const first = String(post.firstname ?? post.first_name ?? "").trim();
  const last = String(post.admlstname ?? post.last_name ?? "").trim();
  const email = normalizeEmail(post.Admemail ?? post.email ?? "");
  const mobile = normalizeMobile(post.admMblNumber ?? post.mobile ?? "");

  if (!first || !last) return { error: "MISSING_NAME" };
  if (!mobile || mobile.length < 10 || mobile.length > 15) return { error: "INVALID_MOBILE" };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "INVALID_EMAIL" };

  let id = String(externalSubmissionId ?? "").trim();
  if (!id) {
    id = `applicationphp-local-${email}-${mobile}`;
  }

  let feeHint = null;
  if (university === "Malaysia") feeHint = "1199.00";
  else if (university === "Alagappa") feeHint = "999.00";

  const payload = {
    external_submission_id: id,
    request_id: id,
    application_ref: id,
    firstname: first,
    admlstname: last,
    first_name: first,
    last_name: last,
    Admemail: email,
    email,
    admMblNumber: mobile,
    mobile,
    gender: String(post.gender ?? "").trim(),
    degree: String(post.degree ?? "").trim(),
    college: String(post.col_Univ ?? "").trim(),
    address: String(post.Admaddress ?? "").trim(),
    exam_centre_city: String(post.location ?? "").trim(),
    preferred_university: university,
    landing_page: config.landing_page ?? "https://issm.in/Application.php",
    enquiry_type: "formal_application",
    form_id: "Application.php",
    source_system: "issm.in/applicationprocess.php",
  };
  if (feeHint) payload.application_fee_hint = feeHint;

  const rawPaymentStatus = String(post.payment_status ?? "").trim();
  const rawCamspayCode = String(post.camspay_status_code ?? post.resc ?? "").trim();
  const verifiedStatuses = ["captured", "paid", "verified", "success"];

  if ("payment_verified" in post) {
    const pv = post.payment_verified;
    if (pv === false || pv === 0 || pv === "0" || pv === "false" || pv === "no") {
      return { error: "PAYMENT_NOT_VERIFIED" };
    }
  }
  if (rawCamspayCode !== "" && rawCamspayCode.toUpperCase() !== "RC111") {
    return { error: "PAYMENT_NOT_VERIFIED" };
  }
  if (rawPaymentStatus !== "" && !verifiedStatuses.includes(rawPaymentStatus.toLowerCase())) {
    return { error: "PAYMENT_NOT_VERIFIED" };
  }
  const isPaymentVerified =
    rawCamspayCode.toUpperCase() === "RC111" ||
    (rawPaymentStatus !== "" && verifiedStatuses.includes(rawPaymentStatus.toLowerCase()));

  if (config.require_verified_payment && !isPaymentVerified) {
    return { error: "PAYMENT_NOT_VERIFIED" };
  }

  if (rawPaymentStatus) payload.payment_status = rawPaymentStatus;
  if (post.amount_paid != null && post.amount_paid !== "") {
    const amtStr = String(post.amount_paid).trim();
    if (isPaymentVerified && (!Number.isFinite(Number(amtStr)) || Number(amtStr) <= 0)) {
      return { error: "INVALID_PAYMENT_AMOUNT" };
    }
    payload.amount_paid = amtStr;
  }
  if (rawCamspayCode) {
    payload.camspay_status_code = rawCamspayCode;
  }
  if (post.camspay_ref || post.camspayrefno) {
    payload.camspay_ref = String(post.camspay_ref ?? post.camspayrefno).trim();
  }
  if (post.payment_reference) {
    payload.payment_reference = String(post.payment_reference).trim();
  }
  if (post.bank_ref_no || post.banktrxnrefno) {
    payload.bank_ref_no = String(post.bank_ref_no ?? post.banktrxnrefno).trim();
  }
  if (post.payment_type || post.trxnpt) {
    payload.payment_type = String(post.payment_type ?? post.trxnpt).trim();
  }
  if (post.transaction_date || post.reqdt) {
    payload.transaction_date = String(post.transaction_date ?? post.reqdt).trim();
  }

  if (university && programmeMap[university]) payload.programme_code = programmeMap[university];
  if (university && offeringMap[university]) payload.offering_code = offeringMap[university];

  const hasOffering =
    Boolean(post.offering_id || post.offering_code || payload.offering_code || payload.programme_code);
  if (university && !hasOffering && !config.allow_unmapped_university) {
    return { error: "UNKNOWN_PROGRAMME" };
  }

  for (const [k, v] of Object.entries(payload)) {
    if (v === "" || v == null || v === "null") delete payload[k];
  }
  return { payload };
}

/**
 * @param {Record<string, any>} config
 * @param {(url: string, headers: Record<string, string>, body: string) => { status: number, raw: string }} transport
 */
export function createMockBridge(config, transport) {
  const outbox = [];
  const maxAttempts = config.max_attempts ?? 8;

  function mark(id, status, error, attempts) {
    outbox.push({ id, status, error, attempts, marker: true });
  }

  function postToApi(payload) {
    const base = String(config.api_base_url ?? "").replace(/\/$/, "");
    const institution = String(config.institution_id ?? "").trim();
    const apiKey = String(config.api_key ?? "");
    if (!base || !institution || !apiKey) {
      return { ok: false, status: 0, retryable: false, error: "NOT_CONFIGURED", body: {} };
    }
    if (config.require_https !== false && !base.startsWith("https://")) {
      return { ok: false, status: 0, retryable: false, error: "HTTPS_REQUIRED", body: {} };
    }
    const url = `${base}/api/public/admissions/applications/${encodeURIComponent(institution)}`;
    const requestId = payload.external_submission_id ?? payload.request_id ?? "";
    const headers = {
      "Content-Type": "application/json",
      "X-ISSM-Application-Key": apiKey,
      "Idempotency-Key": requestId,
    };
    const tr = transport(url, headers, JSON.stringify(payload));
    const status = tr.status ?? 0;
    if (tr.errno) {
      return { ok: false, status: 0, retryable: true, error: `TRANSPORT:${tr.errno}`, body: {} };
    }
    let body = {};
    try {
      body = JSON.parse(tr.raw || "{}");
    } catch {
      body = {};
    }
    const ok = status >= 200 && status < 300 && Boolean(body.ok);
    let retryable = [0, 408, 425, 429, 500, 502, 503, 504].includes(status);
    if ([400, 401, 403, 404, 409, 413, 422].includes(status)) retryable = false;
    return {
      ok,
      status,
      retryable: !ok && retryable,
      error: ok ? null : String(body.reason ?? `HTTP_${status}`),
      body,
    };
  }

  function forward(formPost, externalSubmissionId = "") {
    if (!config.enabled) {
      return { ok: false, status: 0, retryable: false, error: "DISABLED", body: {} };
    }
    const mapped = mapPayload(formPost, externalSubmissionId, config);
    if (mapped.error) {
      return { ok: false, status: 0, retryable: false, error: mapped.error, body: {} };
    }
    const payload = mapped.payload;
    outbox.push({ id: payload.external_submission_id, status: "pending", attempts: 0, payload });
    const result = postToApi(payload);
    if (result.ok) mark(payload.external_submission_id, "delivered", null, 1);
    else {
      mark(
        payload.external_submission_id,
        result.retryable ? "pending" : "failed",
        result.error,
        1,
      );
    }
    return result;
  }

  function processOutbox() {
    const stats = { processed: 0, delivered: 0, failed: 0, pending: 0 };
    const latest = new Map();
    for (const row of outbox) latest.set(row.id, { ...(latest.get(row.id) || {}), ...row });
    for (const [id, row] of latest) {
      if (row.status !== "pending") continue;
      let payload = row.payload;
      if (!payload) {
        for (const prev of outbox) {
          if (prev.id === id && prev.payload) {
            payload = prev.payload;
            break;
          }
        }
      }
      stats.processed++;
      const attempts = (row.attempts ?? 0) + 1;
      const result = postToApi(payload);
      if (result.ok) {
        mark(id, "delivered", null, attempts);
        stats.delivered++;
      } else if (!result.retryable || attempts >= maxAttempts) {
        mark(id, "failed", result.error, attempts);
        stats.failed++;
      } else {
        mark(id, "pending", result.error, attempts);
        stats.pending++;
      }
    }
    return stats;
  }

  return { forward, processOutbox, outbox, postToApi };
}

export function sampleValidPost(overrides = {}) {
  return {
    firstname: "QA",
    admlstname: "Applicant",
    Admemail: "qa-application-bridge@example.com",
    admMblNumber: "9000000010",
    gender: "Female",
    degree: "B.Com",
    col_Univ: "QA College",
    Admaddress: "QA Address",
    location: "Mumbai",
    location2: "Alagappa",
    ...overrides,
  };
}
