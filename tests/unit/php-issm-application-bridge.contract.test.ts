import { readFileSync, existsSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  createMockBridge,
  mapPayload,
  maskPayload,
  normalizeEmail,
  normalizeHistoricalRow,
  normalizeMobile,
  sampleValidPost,
  validateApplicationRef,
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

  describe("2027 Admissions university resolution cases", () => {
    const mbaConfig = {
      ...baseConfig,
      default_offering_code: "MBA-2027",
      default_programme_code: "MBA",
      university_to_offering_code: {
        Alagappa: "MBA-2027",
        Malaysia: "MBA-2027",
      },
    };

    it("Case 1: Alagappa maps to MBA-2027 offering and preserves preferred university", () => {
      const mapped = mapPayload(sampleValidPost({ location2: "Alagappa" }), "REF-ALAGAPPA-1", mbaConfig);
      expect(mapped.error).toBeUndefined();
      expect(mapped.payload?.offering_code).toBe("MBA-2027");
      expect(mapped.payload?.preferred_university).toBe("Alagappa");
    });

    it("Case 2: Malaysia maps to MBA-2027 offering and preserves preferred university", () => {
      const mapped = mapPayload(sampleValidPost({ location2: "Malaysia" }), "REF-MALAYSIA-1", mbaConfig);
      expect(mapped.error).toBeUndefined();
      expect(mapped.payload?.offering_code).toBe("MBA-2027");
      expect(mapped.payload?.preferred_university).toBe("Malaysia");
    });

    it("Case 3: Blank university maps to MBA-2027 offering via default_offering_code", () => {
      const mapped = mapPayload(sampleValidPost({ location2: "" }), "REF-BLANK-1", mbaConfig);
      expect(mapped.error).toBeUndefined();
      expect(mapped.payload?.offering_code).toBe("MBA-2027");
      expect(mapped.payload?.preferred_university).toBeUndefined();
    });

    it("Case 4: Unknown nonblank university fails closed and never silently assigns default offering", () => {
      const mapped = mapPayload(sampleValidPost({ location2: "DelhiUniversity" }), "REF-UNKNOWN-1", mbaConfig);
      expect(mapped.error).toBe("UNKNOWN_PROGRAMME");
      expect(mapped.payload).toBeUndefined();
    });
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

describe("PHP Application bridge — recovery validation & normalization (harness)", () => {
  it("rejects placeholder and malformed application references", () => {
    expect(validateApplicationRef("")).toBe("EMPTY_APPLICATION_REF");
    expect(validateApplicationRef("   ")).toBe("EMPTY_APPLICATION_REF");
    expect(validateApplicationRef("<TARGET_APPLICATION_REF>")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("TARGET_999_APPLICANT")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("REPLACE_ME")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("YOUR_REF_HERE")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("invalid with spaces")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("abc")).toBe("INVALID_APPLICATION_REF");
    expect(validateApplicationRef("ISSMAPPREG202611121200001234")).toBeNull();
  });

  it("normalizes historical single full_name into first and last name", () => {
    const row = {
      name: "Asha Rao",
      email: "asha.rao@example.com",
      phone: "9876543210",
      preferred_university: "Alagappa",
      amount_paid: "999.00",
      camspay_status_code: "RC111",
      camspay_ref: "CAM123456",
      bank_ref_no: "BNK654321",
    };
    const norm = normalizeHistoricalRow(row, "ISSMAPPREG-001");
    expect(norm.first_name).toBe("Asha");
    expect(norm.last_name).toBe("Rao");
    expect(norm.email).toBe("asha.rao@example.com");
    expect(norm.mobile).toBe("9876543210");
    expect(norm.camspay_status_code).toBe("RC111");

    const mapped = mapPayload(norm, "ISSMAPPREG-001", baseConfig);
    expect(mapped.error).toBeUndefined();
    expect(mapped.payload?.first_name).toBe("Asha");
    expect(mapped.payload?.last_name).toBe("Rao");
    expect(mapped.payload?.programme_code).toBe("QA_REVIEW_PROG");
  });

  it("masks PII in dry-run payload for candidate privacy", () => {
    const rawPayload = {
      first_name: "Asha",
      firstname: "Asha",
      last_name: "Rao",
      admlstname: "Rao",
      email: "asha.rao@example.com",
      Admemail: "asha.rao@example.com",
      mobile: "9876543210",
      admMblNumber: "9876543210",
      address: "123 Main St, Anna Nagar, Chennai",
      Admaddress: "123 Main St, Anna Nagar, Chennai",
      camspay_ref: "CAM123456",
      bank_ref_no: "BNK654321",
      payment_reference: "CAM123456",
      programme_code: "MBA-ALAGAPPA-2026",
      amount_paid: "999.00",
    };

    const masked = maskPayload(rawPayload);
    expect(masked.first_name).toBe("A***");
    expect(masked.last_name).toBe("R***");
    expect(masked.email).toBe("as***@example.com");
    expect(masked.mobile).toBe("******3210");
    expect(masked.address).toBe("*** MASKED ADDRESS ***");
    expect(masked.camspay_ref).toBe("CAM***456");
    expect(masked.bank_ref_no).toBe("BNK***321");
    expect(masked.programme_code).toBe("MBA-ALAGAPPA-2026");
    expect(masked.amount_paid).toBe("999.00");
  });
});

const PHP_BIN = existsSync("D:\\ISSM ADMISSION\\ISSM-website-staging-local\\runtime\\php\\php.exe")
  ? "D:\\ISSM ADMISSION\\ISSM-website-staging-local\\runtime\\php\\php.exe"
  : "php";

describe("PHP 8.3 CLI execution — synthetic database fixture and recovery tests", () => {
  const testDir = join(tmpdir(), `issm-php-test-${Date.now()}`);
  const dbPath = join(testDir, "test_applied.db");
  const configPath = join(testDir, "test_config.php");
  const outboxPath = join(testDir, "test_outbox.jsonl");

  const mockStateFile = join(testDir, "mock_state.json");
  const mockRequestsFile = join(testDir, "mock_requests.jsonl");

  function setMockResponse(status: number, body: Record<string, unknown>) {
    writeFileSync(mockStateFile, JSON.stringify({ status, body }), "utf8");
  }

  function getReceivedRequests(): Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> {
    if (!existsSync(mockRequestsFile)) return [];
    const content = readFileSync(mockRequestsFile, "utf8").trim();
    if (!content) return [];
    return content.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  }

  beforeAll(async () => {
    mkdirSync(testDir, { recursive: true });

    setMockResponse(200, { ok: true, result: "SUBMITTED", applicationId: "app-test-uuid-001" });

    const initDbScript = `<?php
      $pdo = new PDO('sqlite:' . ${JSON.stringify(dbPath)});
      $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
      $pdo->exec("CREATE TABLE applied_students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        email TEXT,
        phone TEXT,
        degree TEXT,
        university TEXT,
        address TEXT,
        preferred_exam_center TEXT,
        preferred_university TEXT,
        application_ref TEXT UNIQUE,
        amount_paid TEXT,
        applied_date TEXT,
        camspay_ref TEXT,
        camspay_status TEXT,
        camspay_status_code TEXT,
        created_at TEXT,
        updated_at TEXT
      )");

      $pdo->exec("INSERT INTO applied_students (name, email, phone, degree, university, address, preferred_exam_center, preferred_university, application_ref, amount_paid, applied_date, camspay_ref, camspay_status, camspay_status_code, created_at, updated_at) VALUES ('Asha Rao', 'asha.rao@example.com', '9876543210', 'B.Sc', 'Madras University', '123 Main St, Chennai', 'Chennai', 'Alagappa', 'ISSMAPPREG-RC111-001', '999.00', '2026-11-20 10:00:00', 'CAMREF12345', 'CAPTURED', 'RC111', '2026-11-20 10:00:00', '2026-11-20 10:00:00')");
      $pdo->exec("INSERT INTO applied_students (name, email, phone, degree, university, address, preferred_exam_center, preferred_university, application_ref, amount_paid, applied_date, camspay_ref, camspay_status, camspay_status_code, created_at, updated_at) VALUES ('Vikram Singh', 'vikram@example.com', '9876543211', 'B.Com', 'Delhi Univ', '456 Side St', 'Delhi', 'Alagappa', 'ISSMAPPREG-FAIL-001', '999.00', '2026-11-20 10:05:00', 'CAMREF54321', 'FAILURE', 'RC999', '2026-11-20 10:05:00', '2026-11-20 10:05:00')");
      $pdo->exec("INSERT INTO applied_students (name, email, phone, degree, university, address, preferred_exam_center, preferred_university, application_ref, amount_paid, applied_date, camspay_ref, camspay_status, camspay_status_code, created_at, updated_at) VALUES ('', 'noname@example.com', '9876543212', 'B.A', 'Univ', 'Address', 'City', 'Alagappa', 'ISSMAPPREG-NONAME-001', '999.00', '2026-11-20 10:10:00', 'CAMREF67890', 'CAPTURED', 'RC111', '2026-11-20 10:10:00', '2026-11-20 10:10:00')");
      $pdo->exec("INSERT INTO applied_students (name, email, phone, degree, university, address, preferred_exam_center, preferred_university, application_ref, amount_paid, applied_date, camspay_ref, camspay_status, camspay_status_code, created_at, updated_at) VALUES ('Ravi Kumar', 'ravi@example.com', '9876543213', 'B.E', 'Anna Univ', 'Road', 'City', 'UnknownUniv', 'ISSMAPPREG-UNMAPPED-001', '999.00', '2026-11-20 10:15:00', 'CAMREF11223', 'CAPTURED', 'RC111', '2026-11-20 10:15:00', '2026-11-20 10:15:00')");
    `;
    const initScriptPath = join(testDir, "init_db.php");
    writeFileSync(initScriptPath, initDbScript);
    const initRes = spawnSync(PHP_BIN, [initScriptPath], { encoding: "utf8" });
    if (initRes.status !== 0) {
      throw new Error(`Failed to initialize SQLite test DB: ${initRes.stderr || initRes.stdout}`);
    }

    const configContent = `<?php
      $GLOBALS['issm_app_bridge_http_transport'] = function ($url, $headers, $bodyJson, $timeout) {
          $reqFile = ${JSON.stringify(mockRequestsFile)};
          $stateFile = ${JSON.stringify(mockStateFile)};
          $headersMap = [];
          foreach ($headers as $h) {
              $parts = explode(':', $h, 2);
              if (count($parts) === 2) {
                  $headersMap[strtolower(trim($parts[0]))] = trim($parts[1]);
              }
          }
          $reqData = [
              'url' => $url,
              'headers' => $headersMap,
              'body' => json_decode($bodyJson, true),
              'time' => time(),
          ];
          file_put_contents($reqFile, json_encode($reqData) . "\\n", FILE_APPEND);

          $state = ['status' => 200, 'body' => ['ok' => true, 'result' => 'SUBMITTED', 'applicationId' => 'app-default']];
          if (file_exists($stateFile)) {
              $stateRaw = file_get_contents($stateFile);
              $decoded = json_decode($stateRaw, true);
              if (is_array($decoded)) {
                  $state = $decoded;
              }
          }
          return [
              'status' => (int) ($state['status'] ?? 200),
              'raw' => json_encode($state['body'] ?? ['ok' => true]),
              'errno' => 0,
              'error' => null,
          ];
      };

      return [
        'enabled' => true,
        'api_base_url' => 'http://127.0.0.1:8080',
        'institution_id' => 'fc4973e1-e90b-4fb4-87f0-790646b0f7e0',
        'api_key' => 'issm_app_test_secret_key',
        'require_https' => false,
        'outbox_path' => ${JSON.stringify(outboxPath)},
        'pdo_dsn' => 'sqlite:' . ${JSON.stringify(dbPath)},
        'university_to_programme_code' => ['Alagappa' => 'MBA-ALAGAPPA-2026', 'Malaysia' => 'MBA-MALAYSIA-2026'],
        'university_to_offering_code' => ['Alagappa' => 'MBA-ALAGAPPA-2026', 'Malaysia' => 'MBA-MALAYSIA-2026'],
      ];
    `;
    writeFileSync(configPath, configContent);
  });

  afterAll(() => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch {}
  });

  function runBridgeCli(args: string[]) {
    return spawnSync(PHP_BIN, [BRIDGE_PHP, `--config=${configPath}`, ...args], {
      encoding: "utf8",
    });
  }

  it("1. CLI rejects placeholders and malformed references with exit code 1", () => {
    const res1 = runBridgeCli(["--recover=<TARGET_APPLICATION_REF>"]);
    expect(res1.status).toBe(1);
    const json1 = JSON.parse(res1.stdout);
    expect(json1.ok).toBe(false);
    expect(json1.error).toBe("INVALID_APPLICATION_REF");

    const res2 = runBridgeCli(["--recover=TARGET_999_APPLICANT"]);
    expect(res2.status).toBe(1);
    const json2 = JSON.parse(res2.stdout);
    expect(json2.ok).toBe(false);
    expect(json2.error).toBe("INVALID_APPLICATION_REF");

    const res3 = runBridgeCli(["--recover=REPLACE_ME"]);
    expect(res3.status).toBe(1);
    const json3 = JSON.parse(res3.stdout);
    expect(json3.ok).toBe(false);
    expect(json3.error).toBe("INVALID_APPLICATION_REF");

    const res4 = runBridgeCli(["--recover="]);
    expect(res4.status).toBe(1);
    const json4 = JSON.parse(res4.stdout);
    expect(json4.ok).toBe(false);
    expect(json4.error).toBe("EMPTY_APPLICATION_REF");
  });

  it("2. CLI dry-run executes successfully and masks candidate PII", () => {
    const beforeCount = getReceivedRequests().length;
    const res = runBridgeCli(["--recover=ISSMAPPREG-RC111-001", "--dry-run"]);
    expect(res.status).toBe(0);

    const json = JSON.parse(res.stdout);
    expect(json.ok).toBe(true);
    expect(json.dry_run).toBe(true);
    expect(json.payment_verified).toBe(true);
    expect(json.amount_paid).toBe("999.00");
    expect(json.programme_code).toBe("MBA-ALAGAPPA-2026");

    expect(json.payload.first_name).toBe("A***");
    expect(json.payload.last_name).toBe("R***");
    expect(json.payload.email).toBe("as***@example.com");
    expect(json.payload.mobile).toBe("******3210");
    expect(json.payload.address).toBe("*** MASKED ADDRESS ***");
    expect(json.payload.camspay_ref).toBe("CAM***345");

    expect(res.stdout).not.toContain("Asha");
    expect(res.stdout).not.toContain("Rao");
    expect(res.stdout).not.toContain("9876543210");
    expect(res.stdout).not.toContain("asha.rao@example.com");
    expect(res.stdout).not.toContain("123 Main St");

    expect(getReceivedRequests().length).toBe(beforeCount);
  });

  it("3. CLI rejects non-RC111 payment with PAYMENT_NOT_RC111", () => {
    const res = runBridgeCli(["--recover=ISSMAPPREG-FAIL-001"]);
    expect(res.status).toBe(1);
    const json = JSON.parse(res.stdout);
    expect(json.ok).toBe(false);
    expect(json.error).toBe("PAYMENT_NOT_RC111");
  });

  it("4. CLI rejects record with missing student name with MISSING_NAME", () => {
    const res = runBridgeCli(["--recover=ISSMAPPREG-NONAME-001"]);
    expect(res.status).toBe(1);
    const json = JSON.parse(res.stdout);
    expect(json.ok).toBe(false);
    expect(json.error).toBe("MISSING_NAME");
  });

  it("5. CLI rejects record with unmapped programme with UNKNOWN_PROGRAMME", () => {
    const res = runBridgeCli(["--recover=ISSMAPPREG-UNMAPPED-001"]);
    expect(res.status).toBe(1);
    const json = JSON.parse(res.stdout);
    expect(json.ok).toBe(false);
    expect(json.error).toBe("UNKNOWN_PROGRAMME");
  });

  it("6. CLI live recovery dispatches to Applications API with auth and idempotency", () => {
    setMockResponse(200, { ok: true, result: "SUBMITTED", applicationId: "app-uuid-live-001" });
    const beforeCount = getReceivedRequests().length;

    const res = runBridgeCli(["--recover=ISSMAPPREG-RC111-001"]);
    expect(res.status).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(json.ok).toBe(true);
    expect(json.status).toBe(200);
    expect(json.body.applicationId).toBe("app-uuid-live-001");

    const requests = getReceivedRequests();
    expect(requests.length).toBe(beforeCount + 1);
    const req = requests[requests.length - 1];
    expect(req.url).toContain("/api/public/admissions/applications/fc4973e1-e90b-4fb4-87f0-790646b0f7e0");
    expect(req.headers["x-issm-application-key"]).toBe("issm_app_test_secret_key");
    expect(req.headers["idempotency-key"]).toBe("ISSMAPPREG-RC111-001");
    expect(req.body.first_name).toBe("Asha");
    expect(req.body.last_name).toBe("Rao");
    expect(req.body.email).toBe("asha.rao@example.com");
    expect(req.body.mobile).toBe("9876543210");
    expect(req.body.amount_paid).toBe("999.00");
    expect(req.body.camspay_status_code).toBe("RC111");

    const res2 = runBridgeCli(["--recover=ISSMAPPREG-RC111-001"]);
    expect(res2.status).toBe(0);
    const json2 = JSON.parse(res2.stdout);
    expect(json2.ok).toBe(true);
    expect(json2.status).toBe(200);
  });

  it("7. CLI durable outbox enqueues during CRM outage and delivers on recovery", () => {
    setMockResponse(503, { ok: false, reason: "DATABASE_UNAVAILABLE" });

    const resFail = runBridgeCli(["--recover=ISSMAPPREG-RC111-001"]);
    expect(resFail.status).toBe(1);

    expect(existsSync(outboxPath)).toBe(true);
    const outboxContent = readFileSync(outboxPath, "utf8");
    expect(outboxContent).toContain("ISSMAPPREG-RC111-001");

    setMockResponse(200, { ok: true, result: "SUBMITTED", applicationId: "app-uuid-recovered-001" });

    const resProcess = runBridgeCli(["--process-outbox"]);
    expect(resProcess.status).toBe(0);
    const stats = JSON.parse(resProcess.stdout);
    expect(stats.processed).toBeGreaterThanOrEqual(1);
    expect(stats.delivered).toBeGreaterThanOrEqual(1);
    expect(stats.failed).toBe(0);
  });
});
