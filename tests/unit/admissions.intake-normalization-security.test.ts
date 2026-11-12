import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import {
  buildGoogleServiceAccountAssertion,
  GOOGLE_TOKEN_URL,
  parseGoogleServiceAccount,
} from "@/lib/admissions/google-service-account";
import { isGoogleAdsTestLead, parseGoogleAdsLeadPayload } from "@/lib/admissions/google-ads-payload";
import {
  canonicalIntakeMobile,
  escapeLikePattern,
  normalizeIntakeEmail,
  resolveIntakeSource,
} from "@/lib/admissions/lead-intake-helpers";
import { extractMetaLeadgenReferences } from "@/lib/admissions/meta-lead-payload";
import {
  decryptSecretPayload,
  encryptSecretPayload,
  integrationSecretsAad,
  isEncryptedSecretEnvelope,
  legacyPlaintextSecrets,
  parseSecretsEncryptionKey,
} from "@/lib/admissions/secret-encryption";
import { admissionsLeadAssignmentSettingsUpdateSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const GOOGLE_KEY = "shared-google-webhook-key-123";

function googleFixture(overrides: Record<string, unknown> = {}) {
  return {
    lead_id: "TeSter-123-ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    api_version: "1.0",
    form_id: 40000000000,
    campaign_id: 20000000000,
    google_key: GOOGLE_KEY,
    gcl_id: "gclid-1",
    adgroup_id: 30000000000,
    creative_id: 50000000000,
    user_column_data: [
      { column_name: "Full Name", string_value: "Riya Shah", column_id: "FULL_NAME" },
      { column_name: "User Phone", string_value: "+91 98765 43210", column_id: "PHONE_NUMBER" },
      { column_name: "User Email", string_value: "riya@example.com", column_id: "EMAIL" },
      { column_name: "Which programme?", string_value: "MBA", column_id: "programme_interest" },
    ],
    ...overrides,
  };
}

describe("Google Ads lead form fixtures", () => {
  it("parses user_column_data and uses lead_id as the external id", () => {
    const parsed = parseGoogleAdsLeadPayload(googleFixture());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.leadId).toBe("TeSter-123-ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(parsed.leadId).not.toBe(GOOGLE_KEY);
    expect(parsed.mapped.firstName).toBe("Riya");
    expect(parsed.mapped.lastName).toBe("Shah");
    expect(parsed.mapped.mobile).toBe("+91 98765 43210");
    expect(parsed.mapped.email).toBe("riya@example.com");
    expect(parsed.mapped.programmeCode).toBe("MBA");
    expect(parsed.formId).toBe("40000000000");
    expect(parsed.campaignId).toBe("20000000000");
    expect(Object.values(parsed.record)).not.toContain(GOOGLE_KEY);
  });

  it("detects is_test in all encodings Google may send", () => {
    expect(isGoogleAdsTestLead({ is_test: true })).toBe(true);
    expect(isGoogleAdsTestLead({ is_test: "true" })).toBe(true);
    expect(isGoogleAdsTestLead({ is_test: false })).toBe(false);
    expect(isGoogleAdsTestLead({})).toBe(false);
    const parsed = parseGoogleAdsLeadPayload(googleFixture({ is_test: true }));
    expect(parsed.ok && parsed.isTest).toBe(true);
  });

  it("rejects a missing lead_id instead of falling back to google_key", () => {
    const parsed = parseGoogleAdsLeadPayload(googleFixture({ lead_id: undefined }));
    expect(parsed).toMatchObject({ ok: false, reason: "MISSING_LEAD_ID" });
  });

  it("rejects malformed user_column_data", () => {
    const parsed = parseGoogleAdsLeadPayload(googleFixture({ user_column_data: "oops" }));
    expect(parsed).toMatchObject({ ok: false, reason: "MALFORMED_USER_COLUMN_DATA" });
  });

  it("applies configured field mappings on normalized column keys", () => {
    const parsed = parseGoogleAdsLeadPayload(
      googleFixture({
        user_column_data: [
          { column_name: "Student", string_value: "Aarav Mehta", column_id: "custom_1" },
          { column_name: "Mobile", string_value: "9876500000", column_id: "custom_2" },
        ],
      }),
      [
        { external_field: "Student", issm_field: "full_name" },
        { external_field: "Mobile", issm_field: "mobile" },
      ],
    );
    expect(parsed.ok && parsed.mapped.firstName).toBe("Aarav");
    expect(parsed.ok && parsed.mapped.mobile).toBe("9876500000");
  });

  it("provider source keys google_key only for auth; idempotency uses lead_id", () => {
    const google = read("src/server/services/admissions/providers/google-ads.ts");
    expect(google).toContain("safeTimingEqual");
    expect(google).toContain("`google_ads:${parsed.leadId}`");
    expect(google).toContain("`google_ads:test:${parsed.leadId}`");
    expect(google).not.toMatch(/idempotencyKey:[^\n]*google_key/);
    expect(google).not.toMatch(/externalLeadId:[^\n]*googleKey/);
  });
});

describe("Meta webhook references", () => {
  it("extracts leadgen references and ignores non-leadgen changes", () => {
    const refs = extractMetaLeadgenReferences({
      object: "page",
      entry: [
        {
          id: "PAGE-1",
          changes: [
            { field: "leadgen", value: { leadgen_id: 123, page_id: "PAGE-1", form_id: "F1", created_time: 1 } },
            { field: "feed", value: { leadgen_id: "x" } },
            { field: "leadgen", value: {} },
          ],
        },
      ],
    });
    expect(refs).toEqual([
      {
        leadgenId: "123",
        pageId: "PAGE-1",
        formId: "F1",
        adId: null,
        adsetId: null,
        campaignId: null,
        createdTime: 1,
      },
    ]);
  });

  it("preserves webhook adset/campaign ids when Meta includes them without inventing missing ones", () => {
    const withAttribution = extractMetaLeadgenReferences({
      entry: [
        {
          changes: [
            {
              field: "leadgen",
              value: {
                leadgen_id: "LG-9",
                page_id: "P9",
                form_id: "F9",
                ad_id: "A9",
                adset_id: "S9",
                campaign_id: 7001,
                created_time: 42,
              },
            },
          ],
        },
      ],
    });
    expect(withAttribution).toEqual([
      {
        leadgenId: "LG-9",
        pageId: "P9",
        formId: "F9",
        adId: "A9",
        adsetId: "S9",
        campaignId: "7001",
        createdTime: 42,
      },
    ]);

    const withoutAttribution = extractMetaLeadgenReferences({
      entry: [
        {
          changes: [
            {
              field: "leadgen",
              value: { leadgen_id: "LG-8", page_id: "P8", form_id: "F8", ad_id: "A8", created_time: 7 },
            },
          ],
        },
      ],
    });
    expect(withoutAttribution[0]).toMatchObject({
      leadgenId: "LG-8",
      adId: "A8",
      adsetId: null,
      campaignId: null,
    });
  });
});

describe("central normalization", () => {
  it("canonicalizes Indian mobiles across country-code formats", () => {
    for (const value of ["9876543210", "+91 98765 43210", "919876543210", "09876543210", "0091 9876543210"]) {
      expect(canonicalIntakeMobile(value)).toBe("9876543210");
    }
    expect(canonicalIntakeMobile("+1 415 555 0100")).toBe("14155550100");
    expect(canonicalIntakeMobile(null)).toBe("");
  });

  it("keeps the SQL canonical mobile function in sync with the TS policy", () => {
    const sql = read("supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql");
    expect(sql).toContain("when length(x.d) = 12 and left(x.d, 2) = '91' then right(x.d, 10)");
    expect(sql).toContain("when length(x.d) = 11 and left(x.d, 1) = '0' then right(x.d, 10)");
    expect(sql).toContain("when left(r.d, 2) = '00' then substr(r.d, 3)");
  });

  it("normalizes email and resolves source aliases", () => {
    expect(normalizeIntakeEmail("  Riya@Example.COM ")).toBe("riya@example.com");
    expect(normalizeIntakeEmail("   ")).toBeNull();
    expect(resolveIntakeSource("Facebook")).toBe("META_LEAD_ADS");
    expect(resolveIntakeSource("google ad")).toBe("GOOGLE_ADS");
    expect(resolveIntakeSource("Walk-in")).toBe("WALK_IN");
    expect(resolveIntakeSource("WEBSITE")).toBe("WEBSITE");
    // Unknown free-text normalizes to a catalogue code so vendor sources can resolve.
    expect(resolveIntakeSource("carrier pigeon")).toBe("CARRIER_PIGEON");
    expect(resolveIntakeSource("")).toBeNull();
  });

  it("escapes LIKE wildcards for programme mapping lookups", () => {
    expect(escapeLikePattern("MBA_100%")).toBe("MBA\\_100\\%");
    expect(escapeLikePattern("a\\b")).toBe("a\\\\b");
  });
});

describe("integration secret encryption at rest", () => {
  const key = randomBytes(32);
  const aad = integrationSecretsAad("inst-1", "integ-1");
  const secrets = { app_secret: "meta-app-secret", page_access_token: "EAAtoken" };

  it("round-trips and never stores plaintext", () => {
    const envelope = encryptSecretPayload(secrets, key, aad);
    expect(isEncryptedSecretEnvelope(envelope)).toBe(true);
    expect(JSON.stringify(envelope)).not.toContain("meta-app-secret");
    expect(JSON.stringify(envelope)).not.toContain("EAAtoken");
    expect(decryptSecretPayload(envelope, key, aad)).toEqual(secrets);
  });

  it("uses a fresh IV per encryption", () => {
    const a = encryptSecretPayload(secrets, key, aad);
    const b = encryptSecretPayload(secrets, key, aad);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it("fails on tampering, wrong key, or cross-integration/institution copy", () => {
    const envelope = encryptSecretPayload(secrets, key, aad);
    const tampered = { ...envelope, ct: Buffer.from("x" + envelope.ct).toString("base64") };
    expect(() => decryptSecretPayload(tampered, key, aad)).toThrow();
    expect(() => decryptSecretPayload(envelope, randomBytes(32), aad)).toThrow();
    expect(() => decryptSecretPayload(envelope, key, integrationSecretsAad("inst-2", "integ-1"))).toThrow();
    expect(() => decryptSecretPayload(envelope, key, integrationSecretsAad("inst-1", "integ-2"))).toThrow();
  });

  it("validates the env key and detects legacy plaintext rows", () => {
    expect(parseSecretsEncryptionKey(key.toString("base64"))?.equals(key)).toBe(true);
    expect(parseSecretsEncryptionKey(randomBytes(16).toString("base64"))).toBeNull();
    expect(parseSecretsEncryptionKey("")).toBeNull();
    expect(legacyPlaintextSecrets({ webhook_key: "abc" })).toEqual({ webhook_key: "abc" });
    expect(legacyPlaintextSecrets(encryptSecretPayload(secrets, key, aad))).toBeNull();
  });

  it("keeps the key out of the database and the client bundle", () => {
    const integrations = read("src/server/services/admissions/integrations.ts");
    const bundleCheck = read("scripts/check-client-bundle-secrets.mjs");
    expect(integrations).toContain("encryptSecretPayload");
    expect(integrations).toContain("Secrets were not saved");
    expect(bundleCheck).toContain("ADMISSIONS_SECRETS_ENCRYPTION_KEY");
    expect(read("src/lib/admissions/secret-encryption.ts")).not.toContain("NEXT_PUBLIC");
  });

  it("plaintext migration script is dry-run by default, verified, conditional, and never logs secrets", () => {
    const script = read("scripts/admissions-encrypt-integration-secrets.mjs");
    expect(script).toContain('process.argv.includes("--apply")');
    expect(script).toContain("VERIFY_FAILED");
    expect(script).toContain('.eq("updated_at", row.updated_at)');
    expect(script).toContain("`admissions-integration-secrets:${institutionId}:${integrationId}`");
    const logLines = script.split(/\r?\n/).filter((line) => line.includes("console.log("));
    for (const line of logLines) {
      expect(line).not.toMatch(/plain|secret_payload|envelope|rawKey|serviceKey|\bkey\b/);
    }
  });
});

describe("Google service-account token assertion", () => {
  it("builds a verifiable RS256 JWT for the Sheets readonly scope", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const account = parseGoogleServiceAccount(
      JSON.stringify({ client_email: "svc@example.iam.gserviceaccount.com", private_key: pem }),
    );
    expect(account).not.toBeNull();
    const jwt = buildGoogleServiceAccountAssertion(account!, { nowSeconds: 1_700_000_000 });
    const [header, claims, signature] = jwt.split(".");
    const decoded = JSON.parse(Buffer.from(claims!, "base64url").toString("utf8"));
    expect(decoded).toMatchObject({
      iss: "svc@example.iam.gserviceaccount.com",
      aud: GOOGLE_TOKEN_URL,
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    expect(decoded.scope).toContain("spreadsheets.readonly");
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it("rejects malformed service-account JSON", () => {
    expect(parseGoogleServiceAccount("not json")).toBeNull();
    expect(parseGoogleServiceAccount(JSON.stringify({ client_email: "x" }))).toBeNull();
    expect(parseGoogleServiceAccount(null)).toBeNull();
  });
});

describe("Admissions form payloads vs strict schemas", () => {
  function form(entries: Array<[string, string]>) {
    const fd = new FormData();
    for (const [k, v] of entries) fd.append(k, v);
    return fd;
  }

  it("strips hidden context and React action keys so strict schemas accept the form", () => {
    const fd = form([
      ["$ACTION_ID_abc", ""],
      ["institutionId", "11111111-1111-4111-8111-111111111111"],
      ["intent", "save"],
      ["mode", "ROUND_ROBIN"],
      ["fallbackMode", "LOAD_BALANCED"],
      ["firstContactSlaMinutes", "30"],
    ]);
    const raw = Object.fromEntries(fd);
    expect(admissionsLeadAssignmentSettingsUpdateSchema.safeParse(raw).success).toBe(false);
    const parsed = admissionsLeadAssignmentSettingsUpdateSchema.safeParse(admissionsFormPayload(fd));
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.firstContactSlaMinutes).toBe(30);
  });

  it("drops empty optional fields and omitted id keys", () => {
    const fd = form([
      ["leadId", "abc"],
      ["assignedToUserId", ""],
      ["note", "call back"],
    ]);
    expect(admissionsFormPayload(fd, { omit: ["leadId"], dropEmpty: ["assignedToUserId"] })).toEqual({
      note: "call back",
    });
  });

  it("treats an empty SLA as not configured and rejects out-of-range values", () => {
    const base = { mode: "MANUAL", fallbackMode: "MANUAL" };
    const empty = admissionsLeadAssignmentSettingsUpdateSchema.safeParse({ ...base, firstContactSlaMinutes: "" });
    expect(empty.success && empty.data.firstContactSlaMinutes).toBeNull();
    expect(
      admissionsLeadAssignmentSettingsUpdateSchema.safeParse({ ...base, firstContactSlaMinutes: "0" }).success,
    ).toBe(false);
    expect(
      admissionsLeadAssignmentSettingsUpdateSchema.safeParse({ ...base, firstContactSlaMinutes: "20000" }).success,
    ).toBe(false);
  });
});

describe("reliability migration contract", () => {
  const sql = read("supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql");

  it("is additive: no table drops, no data deletes", () => {
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/delete\s+from/i);
    expect(sql).not.toMatch(/truncate/i);
  });

  it("claim RPC is atomic, bounded and not callable by clients", () => {
    expect(sql).toContain("create or replace function public.admissions_intake_claim_receipt(");
    expect(sql).toContain("set result = 'PROCESSING'");
    expect(sql).toContain("attempt_number = e.attempt_number + 1");
    expect(sql).toMatch(
      /revoke all on function public\.admissions_intake_claim_receipt\(uuid, uuid, integer, integer\)\s+from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /revoke all on function public\.admissions_intake_assign_lead_once\([^)]*\)\s+from public, anon, authenticated/,
    );
  });

  it("clients cannot write receipts directly", () => {
    expect(sql).toContain(
      "revoke insert, update, delete on table public.admission_integration_intake_events from authenticated",
    );
  });

  it("domain event outbox is idempotent, RLS-forced and institution-scoped", () => {
    expect(sql).toContain("create table if not exists public.admission_domain_events");
    expect(sql).toContain("constraint admission_domain_events_key_uidx unique (institution_id, event_key)");
    expect(sql).toContain("alter table public.admission_domain_events force row level security");
    expect(sql).toContain("revoke all on table public.admission_domain_events from public, anon, authenticated");
    expect(sql).toContain("institution_id = public.current_app_user_institution_id()");
    for (const event of ["LEAD_CREATED", "LEAD_ASSIGNED", "LEAD_CONVERTED", "APPLICATION_SUBMITTED"]) {
      expect(sql).toContain(`'${event}'`);
    }
  });

  it("canonical mobile is a generated column with an open-lead index", () => {
    expect(sql).toContain("generated always as (public.admissions_canonical_mobile(mobile)) stored");
    expect(sql).toContain("admission_leads_open_mobile_canonical_idx");
  });
});
