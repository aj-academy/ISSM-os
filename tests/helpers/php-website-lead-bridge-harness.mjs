/** JS harness mirroring php-issm-website-lead-bridge (lead API only). */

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
 * @param {string} [externalId]
 * @param {Record<string, any>} [config]
 * @returns {{ error?: string, hold?: string, payload?: Record<string, string> }}
 */
export function mapLeadPayload(post, externalId = "", config = {}) {
  let university = String(post.location2 ?? "").trim();
  if (university === "null") university = "";
  const programmeMap = config.university_to_programme_code ?? {};
  const first = String(post.firstname ?? post.first_name ?? "").trim();
  const last = String(post.admlstname ?? post.last_name ?? "").trim();
  const email = normalizeEmail(post.Admemail ?? post.email ?? "");
  const mobile = normalizeMobile(post.admMblNumber ?? post.mobile ?? "");
  if (!first || !last) return { error: "MISSING_NAME" };
  if (!mobile || mobile.length < 10 || mobile.length > 15) return { error: "INVALID_MOBILE" };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "INVALID_EMAIL" };

  let id = String(externalId ?? "").trim();
  if (!id) id = `app-reg-lead-${email}-${mobile}`;

  const payload = {
    request_id: id,
    external_submission_id: id,
    full_name: `${first} ${last}`.trim(),
    first_name: first,
    last_name: last,
    email,
    mobile,
    message: [
      "Website application registration (lead capture; programme may be confirmed later by Admissions).",
      university ? `University interest: ${university}` : null,
      `Registration ref: ${id}`,
    ]
      .filter(Boolean)
      .join(" "),
    form_id: "Application.php",
    enquiry_type: "application_registration",
    landing_page: config.landing_page ?? "https://issm.in/Application.php",
    campus: university || undefined,
  };

  let programme = "";
  if (university && programmeMap[university]) programme = String(programmeMap[university]).trim();
  else if (post.programme_code) programme = String(post.programme_code).trim();
  else if (config.default_programme_code) programme = String(config.default_programme_code).trim();

  // Default: programme-neutral (require_programme_code must be explicitly true to hold).
  const requireProgramme = config.require_programme_code === true;
  if (programme) payload.programme_code = programme;
  else if (requireProgramme) return { payload, hold: "HELD_UNMAPPED_PROGRAMME" };

  for (const [k, v] of Object.entries(payload)) {
    if (v === "" || v == null) delete payload[k];
  }
  return { payload };
}

/**
 * @param {Record<string, any>} config
 * @param {(url: string, headers?: Record<string, string>, body?: string) => { status: number, raw: string }} transport
 */
export function createLeadMockBridge(config, transport) {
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
      return { ok: false, status: 0, retryable: false, held: false, error: "NOT_CONFIGURED", body: {} };
    }
    const url = `${base}/api/public/admissions/leads/${encodeURIComponent(institution)}`;
    const requestId = payload.request_id ?? payload.external_submission_id ?? "";
    const headers = {
      "Content-Type": "application/json",
      "X-ISSM-Lead-Key": apiKey,
      "Idempotency-Key": requestId,
    };
    const tr = transport(url, headers, JSON.stringify(payload));
    const status = tr.status ?? 0;
    let body = {};
    try {
      body = JSON.parse(tr.raw || "{}");
    } catch {
      body = {};
    }
    const ok = status >= 200 && status < 300 && Boolean(body.ok);
    const reason = String(body.reason ?? `HTTP_${status}`);
    let retryable = [0, 408, 425, 429, 500, 502, 503, 504].includes(status);
    if ([400, 401, 403, 404, 409, 413, 422].includes(status)) retryable = false;
    const hold = !ok && ["UNKNOWN_PROGRAMME", "UNKNOWN_OFFERING", "FAILED_MAPPING"].includes(reason);
    return {
      ok,
      status,
      retryable: !ok && retryable,
      held: hold,
      hold,
      error: ok ? null : reason,
      body,
    };
  }

  function forward(formPost, externalId = "") {
    if (!config.enabled) {
      return { ok: false, status: 0, retryable: false, held: false, error: "DISABLED", body: {} };
    }
    const mapped = mapLeadPayload(formPost, externalId, config);
    if (mapped.error && !mapped.payload) {
      return { ok: false, status: 0, retryable: false, held: false, error: mapped.error, body: {} };
    }
    const payload = mapped.payload;
    if (mapped.hold) {
      outbox.push({
        id: payload.request_id,
        status: "held_mapping",
        attempts: 0,
        payload,
        error: mapped.hold,
      });
      return { ok: false, status: 0, retryable: false, held: true, error: mapped.hold, body: {} };
    }
    outbox.push({ id: payload.request_id, status: "pending", attempts: 0, payload });
    const result = postToApi(payload);
    if (result.ok) mark(payload.request_id, "delivered", null, 1);
    else if (result.hold) mark(payload.request_id, "held_mapping", result.error, 1);
    else mark(payload.request_id, result.retryable ? "pending" : "failed", result.error, 1);
    return { ...result, held: Boolean(result.held || result.hold) };
  }

  function processOutbox() {
    const stats = { processed: 0, delivered: 0, failed: 0, pending: 0, held: 0 };
    const latest = new Map();
    for (const row of outbox) latest.set(row.id, { ...(latest.get(row.id) || {}), ...row });
    for (const [id, row] of latest) {
      if (row.status === "held_mapping") {
        stats.held++;
        continue;
      }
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
      } else if (result.hold) {
        mark(id, "held_mapping", result.error, attempts);
        stats.held++;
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

export function sampleRegPost(overrides = {}) {
  return {
    firstname: "QA",
    admlstname: "Lead",
    Admemail: "qa-reg-lead@example.com",
    admMblNumber: "9000000020",
    degree: "B.Com",
    location: "Chennai",
    location2: "Alagappa",
    ...overrides,
  };
}
