import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createLeadMockBridge,
  mapLeadPayload,
  sampleRegPost,
} from "../helpers/php-website-lead-bridge-harness.mjs";

const ROOT = process.cwd();
const BRIDGE = join(ROOT, "integrations/php-issm-website-lead-bridge/issm-website-lead-bridge.php");
const WP_CLIENT = join(
  ROOT,
  "integrations/wordpress-issm-forminator-connector/includes/class-issm-fc-client.php",
);
const WP_HOOKS = join(
  ROOT,
  "integrations/wordpress-issm-forminator-connector/includes/class-issm-fc-hooks.php",
);
const APP_BRIDGE = join(ROOT, "integrations/php-issm-application-bridge/issm-application-bridge.php");
const CAMSUCCESS_SNIPPET = join(
  ROOT,
  "integrations/php-issm-application-bridge/staging/camsuccess.issm-hook.snippet.php",
);

const baseConfig = {
  enabled: true,
  api_base_url: "https://qa-preview.example.com",
  institution_id: "6131c818-b55b-4ca1-9c48-0d885c32bc8d",
  api_key: "issm_wl_test_key",
  require_https: true,
  require_programme_code: true,
  max_attempts: 3,
  university_to_programme_code: { Alagappa: "QA_REVIEW_PROG", Malaysia: "QA_REVIEW_PROG" },
};

describe("Lead-only PHP bridge package", () => {
  it("ships lead bridge and posts to Lead API not Applications API", () => {
    expect(existsSync(BRIDGE)).toBe(true);
    const php = readFileSync(BRIDGE, "utf8");
    expect(php).toContain("/api/public/admissions/leads/");
    expect(php).toContain("X-ISSM-Lead-Key");
    expect(php).not.toContain("/api/public/admissions/applications/");
    expect(php).toContain("held_mapping");
    expect(php).toContain("issm_lead_bridge_release_held_mappings");
  });

  it("does not require Applications API or payment hooks for lead scope", () => {
    const cams = readFileSync(CAMSUCCESS_SNIPPET, "utf8");
    expect(cams).toMatch(/DEPRECATED|Do NOT install/i);
    // Existing applications bridge remains in repo but is out of lead-only scope.
    expect(existsSync(APP_BRIDGE)).toBe(true);
  });
});

describe("WordPress Forminator → leads", () => {
  it("2313/2255 client uses Lead API with server-side key header", () => {
    const client = readFileSync(WP_CLIENT, "utf8");
    expect(client).toContain("/api/public/admissions/leads/");
    expect(client).toContain("X-ISSM-Lead-Key");
    expect(client).not.toContain("/api/public/admissions/applications/");
    const hooks = readFileSync(WP_HOOKS, "utf8");
    expect(hooks).toContain("held_mapping");
    expect(hooks).toContain("HELD_UNMAPPED_PROGRAMME");
  });
});

describe("PHP registration → lead mapping", () => {
  it("queues a lead with registration ref idempotency without payment fields", () => {
    const mapped = mapLeadPayload(sampleRegPost(), "ISSMAPPREG202611121800001111", baseConfig);
    expect(mapped.hold).toBeUndefined();
    expect(mapped.payload?.request_id).toBe("ISSMAPPREG202611121800001111");
    expect(mapped.payload?.enquiry_type).toBe("application_registration");
    expect(mapped.payload?.programme_code).toBe("QA_REVIEW_PROG");
    expect(mapped.payload?.campus).toBe("Alagappa");
    expect(JSON.stringify(mapped.payload)).not.toMatch(/camspay|payment_status|amount_paid/i);
  });

  it("delivers programme-neutral lead with university interest (no invented programme_code)", () => {
    const mapped = mapLeadPayload(sampleRegPost({ location2: "Alagappa" }), "ISSMAPPREG-NEUTRAL-1", {
      ...baseConfig,
      university_to_programme_code: {},
      require_programme_code: false,
    });
    expect(mapped.hold).toBeUndefined();
    expect(mapped.payload?.programme_code).toBeUndefined();
    expect(mapped.payload?.campus).toBe("Alagappa");
    expect(mapped.payload?.message).toMatch(/University interest: Alagappa/);
  });

  it("holds only when require_programme_code is explicitly enabled", () => {
    const mapped = mapLeadPayload(sampleRegPost({ location2: "Malaysia" }), "ISSMAPPREG-HOLD-1", {
      ...baseConfig,
      university_to_programme_code: {},
      require_programme_code: true,
    });
    expect(mapped.hold).toBe("HELD_UNMAPPED_PROGRAMME");
  });

  it("lead capture does not require payment success — forward works pre-pay", () => {
    const calls: string[] = [];
    const bridge = createLeadMockBridge(baseConfig, (url) => {
      calls.push(url);
      return { status: 201, raw: JSON.stringify({ ok: true, result: "CREATED" }) };
    });
    const result = bridge.forward(sampleRegPost(), "ISSMAPPREG-PREPAY-1");
    expect(result.ok).toBe(true);
    expect(calls[0]).toContain("/api/public/admissions/leads/");
  });

  it("CRM failure leaves website registration path unblocked (returns error, no throw)", () => {
    const bridge = createLeadMockBridge(baseConfig, () => ({
      status: 503,
      raw: JSON.stringify({ ok: false, reason: "TEMPORARILY_UNAVAILABLE" }),
    }));
    const result = bridge.forward(sampleRegPost(), "ISSMAPPREG-RETRY-1");
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    const stats = bridge.processOutbox();
    // Still pending or delivered on second attempt depending on transport; ensure no crash.
    expect(stats.processed).toBeGreaterThanOrEqual(1);
  });

  it("duplicate idempotency key is non-retryable conflict-style ack from API", () => {
    const bridge = createLeadMockBridge(baseConfig, () => ({
      status: 200,
      raw: JSON.stringify({ ok: true, result: "DUPLICATE" }),
    }));
    const result = bridge.forward(sampleRegPost(), "ISSMAPPREG-DUP-1");
    expect(result.ok).toBe(true);
  });

  it("institution isolation on Lead URL", () => {
    const other = { ...baseConfig, institution_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" };
    let seen = "";
    const bridge = createLeadMockBridge(other, (url) => {
      seen = url;
      return { status: 201, raw: JSON.stringify({ ok: true }) };
    });
    bridge.forward(sampleRegPost(), "ISSMAPPREG-ISO-1");
    expect(seen).toContain(other.institution_id);
    expect(seen).not.toContain(baseConfig.institution_id);
  });

  it("UNKNOWN_PROGRAMME from API is held not marked delivered", () => {
    const bridge = createLeadMockBridge(
      { ...baseConfig, university_to_programme_code: { Alagappa: "WRONG" } },
      () => ({ status: 400, raw: JSON.stringify({ ok: false, reason: "UNKNOWN_PROGRAMME" }) }),
    );
    const result = bridge.forward(sampleRegPost(), "ISSMAPPREG-BADMAP-1");
    expect(result.ok).toBe(false);
    expect(result.held).toBe(true);
    const latest = bridge.outbox[bridge.outbox.length - 1];
    expect(latest.status).toBe("held_mapping");
  });
});

describe("Payment code unchanged guard", () => {
  it("lead bridge source does not implement payment amounts or callbacks", () => {
    const php = readFileSync(BRIDGE, "utf8");
    expect(php).not.toMatch(/camsuccess\.php|camfailure\.php|1199\.00|payment_gateway|cppro1\.camspay/i);
    expect(php).toContain("/api/public/admissions/leads/");
  });
});
