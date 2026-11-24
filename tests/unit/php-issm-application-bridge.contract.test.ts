import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createMockBridge,
  mapPayload,
  normalizeEmail,
  normalizeMobile,
  sampleValidPost,
} from "../helpers/php-application-bridge-harness.mjs";

const ROOT = process.cwd();
const BRIDGE_PHP = join(ROOT, "integrations/php-issm-application-bridge/issm-application-bridge.php");
const CONFIG_EXAMPLE = join(ROOT, "integrations/php-issm-application-bridge/config.example.php");
const SNIPPET = join(
  ROOT,
  "integrations/php-issm-application-bridge/include-after-local-save.snippet.php",
);
const README = join(ROOT, "integrations/php-issm-application-bridge/README.md");

const baseConfig = {
  enabled: true,
  api_base_url: "https://qa-preview.example.com",
  institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d",
  api_key: "issm_wl_test_key",
  require_https: true,
  max_attempts: 3,
  landing_page: "https://issm.in/Application.php",
  allow_unmapped_university: false,
  university_to_programme_code: { Alagappa: "QA_REVIEW_PROG", Malaysia: "QA_REVIEW_PROG" },
  university_to_offering_code: {},
};

describe("PHP Application bridge — source package", () => {
  it("ships bridge, config example, snippet, and README", () => {
    expect(existsSync(BRIDGE_PHP)).toBe(true);
    expect(existsSync(CONFIG_EXAMPLE)).toBe(true);
    expect(existsSync(SNIPPET)).toBe(true);
    expect(existsSync(README)).toBe(true);
  });

  it("uses Applications API auth header and does not expose key to browser", () => {
    const php = readFileSync(BRIDGE_PHP, "utf8");
    expect(php).toContain("X-ISSM-Application-Key");
    expect(php).toContain("/api/public/admissions/applications/");
    expect(php).toContain("Idempotency-Key");
    expect(php).not.toMatch(/echo\s+\$apiKey|print\s+\$apiKey/);
    expect(php).toContain("UNKNOWN_PROGRAMME");
    expect(php).toContain("issm_application_bridge_process_outbox");
    expect(php).toContain("issm_application_bridge_recover_single");
    expect(php).toContain("--recover");
    expect(php).toContain("--process-outbox");
  });

  it("documents that Application.php / applicationprocess.php are not in-repo", () => {
    const readme = readFileSync(README, "utf8");
    expect(readme).toMatch(/Application\.php/i);
    expect(readme).toMatch(/applicationprocess\.php/i);
    expect(readme).toMatch(/NOT in (the )?ISSM-os|not in-repo|unavailable|MISSING/i);
  });
});

describe("PHP Application bridge — mapping contracts (JS harness)", () => {
  it("normalizes email and Indian mobile", () => {
    expect(normalizeEmail("  QA@Example.COM ")).toBe("qa@example.com");
    expect(normalizeMobile("+91 90000-00010")).toBe("9000000010");
    expect(normalizeMobile("09000000010")).toBe("9000000010");
    expect(normalizeMobile("919000000010")).toBe("9000000010");
  });

  it("accepts valid application with mapped university", () => {
    const mapped = mapPayload(sampleValidPost(), "ISSMAPPREG202611121200001234", baseConfig);
    expect(mapped.error).toBeUndefined();
    expect(mapped.payload?.programme_code).toBe("QA_REVIEW_PROG");
    expect(mapped.payload?.external_submission_id).toBe("ISSMAPPREG202611121200001234");
    expect(mapped.payload?.application_ref).toBe("ISSMAPPREG202611121200001234");
    expect(mapped.payload?.enquiry_type).toBe("formal_application");
    expect(mapped.payload?.form_id).toBe("Application.php");
    expect(mapped.payload?.application_fee_hint).toBe("999.00");
    expect(mapped.payload?.source_system).toBe("issm.in/applicationprocess.php");
  });

  it("sets Malaysia fee hint from source fee branch", () => {
    const mapped = mapPayload(
      sampleValidPost({ location2: "Malaysia" }),
      "ISSMAPPREG-MY-1",
      baseConfig,
    );
    expect(mapped.error).toBeUndefined();
    expect(mapped.payload?.application_fee_hint).toBe("1199.00");
  });

  it("passes camsuccess payment enrichment without changing fee policy", () => {
    const mapped = mapPayload(
      sampleValidPost({
        payment_status: "captured",
        amount_paid: "999.00",
        camspay_status_code: "RC111",
        camspay_ref: "CAMS999111",
        bank_ref_no: "BNK777222",
      }),
      "ISSMAPPREG-PAY-1",
      baseConfig,
    );
    expect(mapped.error).toBeUndefined();
    expect(mapped.payload?.payment_status).toBe("captured");
    expect(mapped.payload?.amount_paid).toBe("999.00");
    expect(mapped.payload?.camspay_status_code).toBe("RC111");
    expect(mapped.payload?.camspay_ref).toBe("CAMS999111");
    expect(mapped.payload?.bank_ref_no).toBe("BNK777222");
    expect(mapped.payload?.application_fee_hint).toBe("999.00");
  });

  it("blocks failed or unverified payment gateway callbacks (never forwards as paid)", () => {
    expect(
      mapPayload(
        sampleValidPost({ camspay_status_code: "FAILURE", amount_paid: "999.00" }),
        "ISSMAPPREG-FAIL-1",
        baseConfig,
      ).error,
    ).toBe("PAYMENT_NOT_VERIFIED");

    expect(
      mapPayload(
        sampleValidPost({ payment_status: "failed" }),
        "ISSMAPPREG-FAIL-2",
        baseConfig,
      ).error,
    ).toBe("PAYMENT_NOT_VERIFIED");

    expect(
      mapPayload(
        sampleValidPost({ payment_status: "pending" }),
        "ISSMAPPREG-PEND-1",
        baseConfig,
      ).error,
    ).toBe("PAYMENT_NOT_VERIFIED");

    expect(
      mapPayload(
        sampleValidPost(),
        "ISSMAPPREG-UNPAID-1",
        { ...baseConfig, require_verified_payment: true },
      ).error,
    ).toBe("PAYMENT_NOT_VERIFIED");
  });

  it("rejects missing name / invalid mobile / invalid email", () => {
    expect(mapPayload(sampleValidPost({ firstname: "" }), "", baseConfig).error).toBe(
      "MISSING_NAME",
    );
    expect(mapPayload(sampleValidPost({ admMblNumber: "123" }), "", baseConfig).error).toBe(
      "INVALID_MOBILE",
    );
    expect(mapPayload(sampleValidPost({ Admemail: "not-an-email" }), "", baseConfig).error).toBe(
      "INVALID_EMAIL",
    );
  });

  it("rejects unknown programme when university unmapped", () => {
    const mapped = mapPayload(sampleValidPost({ location2: "UnknownU" }), "", baseConfig);
    expect(mapped.error).toBe("UNKNOWN_PROGRAMME");
  });
});

describe("PHP Application bridge — mocked transport", () => {
  it("valid submission posts Applications URL with auth + idempotency", () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const bridge = createMockBridge(baseConfig, (url, headers, body) => {
      calls.push({ url, headers, body });
      return {
        status: 201,
        raw: JSON.stringify({ ok: true, application_id: "00000000-0000-4000-8000-000000000001" }),
      };
    });
    const result = bridge.forward(sampleValidPost(), "req-valid-1");
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain(
      `/api/public/admissions/applications/${baseConfig.institution_id}`,
    );
    expect(calls[0].headers["X-ISSM-Application-Key"]).toBe(baseConfig.api_key);
    expect(calls[0].headers["Idempotency-Key"]).toBe("req-valid-1");
    const body = JSON.parse(calls[0].body);
    expect(body.email).toBe("qa-application-bridge@example.com");
    expect(body.mobile).toBe("9000000010");
  });

  it("duplicate request returns non-retryable conflict from API", () => {
    const bridge = createMockBridge(baseConfig, () => ({
      status: 409,
      raw: JSON.stringify({ ok: false, reason: "DUPLICATE_SUBMISSION" }),
    }));
    const result = bridge.forward(sampleValidPost(), "req-dup-1");
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.error).toBe("DUPLICATE_SUBMISSION");
  });

  it("incorrect API key is non-retryable", () => {
    const bridge = createMockBridge(baseConfig, () => ({
      status: 401,
      raw: JSON.stringify({ ok: false, reason: "UNAUTHORIZED" }),
    }));
    const result = bridge.forward(sampleValidPost(), "req-bad-key");
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.status).toBe(401);
  });

  it("temporary CRM failure is retryable and outbox eventually delivers", () => {
    let n = 0;
    const bridge = createMockBridge(baseConfig, () => {
      n += 1;
      if (n === 1) return { status: 503, raw: JSON.stringify({ ok: false, reason: "TEMP" }) };
      return { status: 201, raw: JSON.stringify({ ok: true }) };
    });
    const first = bridge.forward(sampleValidPost(), "req-retry-1");
    expect(first.ok).toBe(false);
    expect(first.retryable).toBe(true);
    const stats = bridge.processOutbox();
    expect(stats.delivered).toBe(1);
  });

  it("institution isolation — URL embeds configured institution only", () => {
    const other = {
      ...baseConfig,
      institution_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    };
    let seen = "";
    const bridge = createMockBridge(other, (url) => {
      seen = url;
      return { status: 201, raw: JSON.stringify({ ok: true }) };
    });
    bridge.forward(sampleValidPost(), "req-iso-1");
    expect(seen).toContain(other.institution_id);
    expect(seen).not.toContain(baseConfig.institution_id);
  });

  it("does not activate email or WhatsApp (payload has no send flags)", () => {
    let body = "";
    const bridge = createMockBridge(baseConfig, (_u, _h, b) => {
      body = b;
      return { status: 201, raw: JSON.stringify({ ok: true }) };
    });
    bridge.forward(sampleValidPost(), "req-no-msg");
    const parsed = JSON.parse(body);
    expect(parsed.send_email).toBeUndefined();
    expect(parsed.send_whatsapp).toBeUndefined();
    expect(parsed.activate_communications).toBeUndefined();
  });

  it("disabled bridge does not call transport", () => {
    let called = false;
    const bridge = createMockBridge({ ...baseConfig, enabled: false }, () => {
      called = true;
      return { status: 201, raw: "{}" };
    });
    const result = bridge.forward(sampleValidPost(), "req-off");
    expect(result.error).toBe("DISABLED");
    expect(called).toBe(false);
  });
});

describe("Original PHP website writers — availability", () => {
  it("does not invent Application.php or applicationprocess.php in this repo", () => {
    expect(existsSync(join(ROOT, "Application.php"))).toBe(false);
    expect(existsSync(join(ROOT, "applicationprocess.php"))).toBe(false);
    expect(existsSync(join(ROOT, "website/Application.php"))).toBe(false);
  });
});
